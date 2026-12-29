import os
import json
import base64
import hashlib
import sqlite3
import tempfile
import urllib.request
from pathlib import Path
from datetime import date
from typing import Optional
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from sarvamai import SarvamAI

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(dotenv_path=BASE_DIR / ".env", override=False)

app = FastAPI(title="Spottr API — Gamified Multilingual Voice Gym & Calorie Coach")
from coach_router import coach_router
app.include_router(coach_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SUPPORTED_LANGUAGES = [
    {"code": "hi-IN", "label": "Hindi / Hinglish"},
    {"code": "gu-IN", "label": "Gujarati"},
    {"code": "mr-IN", "label": "Marathi"},
    {"code": "ta-IN", "label": "Tamil"},
    {"code": "te-IN", "label": "Telugu"},
    {"code": "kn-IN", "label": "Kannada"},
    {"code": "bn-IN", "label": "Bengali"},
    {"code": "pa-IN", "label": "Punjabi"},
    {"code": "ml-IN", "label": "Malayalam"},
    {"code": "or-IN", "label": "Odia"},
]

# Valid bulbul:v4-flash speakers verified against Sarvam TTS API
TTS_SPEAKER_BY_LANG = {
    "hi-IN": "kavya_hi_conversational",
    "gu-IN": "pooja_gu_conversational",
    "mr-IN": "ishita_mr_conversational",
    "ta-IN": "nila_ta_customer",
    "te-IN": "kavitha_te_conversation",
    "kn-IN": "chaitra_kn_conversation",
    "bn-IN": "roopa_bn_conversational",
    "pa-IN": "anand_pa_conversation",
    "ml-IN": "anagha_ml_companion",
    "or-IN": "rashmita_or_companion",
}

DB_PATH = str(BASE_DIR / "spottr.db")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS user_profile (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            weight_kg REAL DEFAULT 58.0,
            daily_target_kcal INTEGER DEFAULT 1700,
            dietary_pref TEXT DEFAULT 'Vegetarian (No Egg, Low Sugar)',
            preferred_lang TEXT DEFAULT 'hi-IN',
            xp INTEGER DEFAULT 120,
            streak_days INTEGER DEFAULT 3
        )
    """)
    cur.execute("INSERT OR IGNORE INTO user_profile (id) VALUES (1)")
    cur.execute("""
        CREATE TABLE IF NOT EXISTS meal_cache (
            cache_key TEXT PRIMARY KEY,
            response_json TEXT NOT NULL
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS daily_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            log_date TEXT NOT NULL,
            item TEXT NOT NULL,
            calories INTEGER NOT NULL,
            protein_g REAL DEFAULT 0,
            carbs_g REAL DEFAULT 0,
            fats_g REAL DEFAULT 0,
            source TEXT DEFAULT 'text',
            coach_tip TEXT DEFAULT ''
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS burn_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            log_date TEXT NOT NULL,
            exercise TEXT NOT NULL,
            minutes INTEGER NOT NULL,
            burned_kcal INTEGER NOT NULL,
            xp_earned INTEGER DEFAULT 50
        )
    """)
    conn.commit()
    conn.close()


init_db()


def get_sarvam_client() -> SarvamAI:
    api_key = os.getenv("SARVAM_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="SARVAM_API_KEY not configured in backend/.env")
    return SarvamAI(api_subscription_key=api_key)


def extract_json_object(text: str) -> dict:
    cleaned = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    decoder = json.JSONDecoder()

    try:
        obj = json.loads(cleaned)
        if isinstance(obj, dict):
            return obj
    except json.JSONDecodeError:
        pass

    idx = 0
    while True:
        start = cleaned.find("{", idx)
        if start == -1:
            break
        try:
            obj, _ = decoder.raw_decode(cleaned[start:])
            if isinstance(obj, dict) and "calories" in obj and isinstance(obj["calories"], (int, float)) and obj["calories"] > 0 and str(obj.get("item", "")).strip() not in {"", "..."}:
                return obj
        except json.JSONDecodeError:
            pass
        idx = start + 1

    raise HTTPException(
        status_code=502,
        detail=f"Could not parse JSON object from sarvam-105b output: {cleaned[:300]}",
    )


def fallback_meal_estimate(meal_text: str) -> dict:
    lower = meal_text.lower()
    if "samosa" in lower and "chai" in lower:
        return {"item": meal_text.strip(), "calories": 320, "protein_g": 6.0, "carbs_g": 40.0, "fats_g": 15.0, "coach_tip": "Fried snack alert, walk it off!", "fallback": True}
    if "samosa" in lower:
        return {"item": meal_text.strip(), "calories": 260, "protein_g": 5.0, "carbs_g": 31.0, "fats_g": 13.0, "coach_tip": "1 samosa done, incline walk pending!", "fallback": True}
    if "roti" in lower and "dal" in lower:
        return {"item": meal_text.strip(), "calories": 360, "protein_g": 14.0, "carbs_g": 58.0, "fats_g": 7.0, "coach_tip": "Solid ghar ka meal, keep going!", "fallback": True}
    if "paneer" in lower:
        return {"item": meal_text.strip(), "calories": 340, "protein_g": 20.0, "carbs_g": 14.0, "fats_g": 21.0, "coach_tip": "Good protein hit for recovery!", "fallback": True}
    return {"item": meal_text.strip(), "calories": 300, "protein_g": 9.0, "carbs_g": 42.0, "fats_g": 10.0, "coach_tip": "Estimated meal logged, stay consistent!", "fallback": True}


def analyze_plate_with_gemini(image_bytes: bytes, mime_type: str, language: str, dietary_pref: str) -> Optional[dict]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    model = os.getenv("SPOTTR_VISION_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    url = f"[https://generativelanguage.googleapis.com/v1beta/models/](https://generativelanguage.googleapis.com/v1beta/models/){model}:generateContent?key={api_key}"

    prompt = (
        "Identify the visible food items in this plate or bowl photo and estimate nutrition. "
        f"Diet context: {dietary_pref}. Coach tip language: {language}. "
        "Return ONLY JSON with keys: item (string), calories (number), protein_g (number), "
        "carbs_g (number), fats_g (number), fiber_g (number), iron_mg (number), "
        "calcium_mg (number), b12_mcg (number), coach_tip (short <=12 words)."
    )

    payload = {
        "contents": [{
            "parts": [
                {"text": prompt},
                {
                    "inline_data": {
                        "mime_type": mime_type or "image/jpeg",
                        "data": base64.b64encode(image_bytes).decode("ascii"),
                    }
                },
            ]
        }],
        "generationConfig": {"responseMimeType": "application/json"},
    }

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = extract_json_object(text)
        parsed["item"] = str(parsed.get("item") or "Scanned Plate").strip()
        parsed["calories"] = max(1, int(round(float(parsed.get("calories", 350)))))
        parsed["protein_g"] = round(float(parsed.get("protein_g", 14.0)), 1)
        parsed["carbs_g"] = round(float(parsed.get("carbs_g", 35.0)), 1)
        parsed["fats_g"] = round(float(parsed.get("fats_g", 12.0)), 1)
        parsed["fiber_g"] = round(float(parsed.get("fiber_g", 5.0)), 1)
        parsed["iron_mg"] = round(float(parsed.get("iron_mg", 2.5)), 1)
        parsed["calcium_mg"] = round(float(parsed.get("calcium_mg", 140.0)), 1)
        parsed["b12_mcg"] = round(float(parsed.get("b12_mcg", 0.5)), 2)
        parsed["coach_tip"] = str(parsed.get("coach_tip") or "Scanned plate logged!").strip()
        parsed["fallback"] = False
        return parsed
    except Exception as exc:
        print(f"[GEMINI VISION ERROR] model={model}: {type(exc).__name__}: {exc}")
        return None


def calculate_burn_quests(surplus_kcal: int, weight_kg: float):
    target_burn = surplus_kcal if surplus_kcal > 0 else 150
    exercises = [
        {"id": "treadmill", "name": "Incline Treadmill Walk (12% @ 5 km/h)", "met": 6.0, "xp": 60, "badge": "Samosa Slayer"},
        {"id": "walk", "name": "Brisk Outdoor Walk (10k-Step Pace)", "met": 4.3, "xp": 50, "badge": "10K Step Warrior"},
        {"id": "planks", "name": "Planks & Bodyweight Circuit", "met": 7.0, "xp": 65, "badge": "Core Crusher"},
    ]
    quests = []
    for ex in exercises:
        kcal_per_min = (ex["met"] * 3.5 * weight_kg) / 200
        mins = max(10, round(target_burn / kcal_per_min))
        quests.append({
            "id": ex["id"],
            "exercise": ex["name"],
            "minutes": mins,
            "estimated_burn_kcal": round(mins * kcal_per_min),
            "xp_reward": ex["xp"],
            "badge": ex["badge"],
            "is_recovery": surplus_kcal > 0,
        })
    return quests


def get_smart_meal_swaps(remaining_kcal: int):
    if remaining_kcal <= 0:
        return [
            {"meal": "Jeera Ajwain Warm Water + Cucumber Slices", "kcal": 35, "protein_g": 1.5, "tag": "Zero-Surplus Detox"},
            {"meal": "Clear Vegetable Soup (No Cornstarch)", "kcal": 75, "protein_g": 3.0, "tag": "Light Recovery"},
        ]
    if remaining_kcal <= 350:
        return [
            {"meal": "1 Bowl Masoor Dal + Kachumber Salad", "kcal": 190, "protein_g": 11.0, "tag": "High-Protein Light Dinner"},
            {"meal": "1 Suji / Besan Chilla + Mint Chutney", "kcal": 175, "protein_g": 8.5, "tag": "Preference Match"},
        ]
    return [
        {"meal": "2 Phulka Roti + Bhindi Sabzi + 1 Bowl Dal", "kcal": 440, "protein_g": 16.0, "tag": "Balanced Home Meal"},
        {"meal": "100g Grilled Paneer Tikka + Stir-Fry Veggies", "kcal": 360, "protein_g": 22.0, "tag": "Gym Recovery Protein"},
    ]


def build_dashboard_state():
    today = date.today().isoformat()
    conn = get_db()
    cur = conn.cursor()
    profile = dict(cur.execute("SELECT * FROM user_profile WHERE id = 1").fetchone())
    meals = [dict(r) for r in cur.execute("SELECT * FROM daily_logs WHERE log_date = ? ORDER BY id DESC", (today,)).fetchall()]
    burns = [dict(r) for r in cur.execute("SELECT * FROM burn_logs WHERE log_date = ? ORDER BY id DESC", (today,)).fetchall()]
    conn.close()

    consumed_kcal = sum(m["calories"] for m in meals)
    burned_kcal = sum(b["burned_kcal"] for b in burns)
    protein_g = round(sum(m["protein_g"] for m in meals), 1)
    carbs_g = round(sum(m["carbs_g"] for m in meals), 1)
    fats_g = round(sum(m["fats_g"] for m in meals), 1)

    net_kcal = max(0, consumed_kcal - burned_kcal)
    target = profile["daily_target_kcal"]
    surplus_kcal = max(0, net_kcal - target)
    remaining_kcal = max(0, target - net_kcal)

    shield_hp = max(15, min(100, 100 - round(surplus_kcal / 5) + min(30, round(burned_kcal / 10))))
    level = (profile["xp"] // 250) + 1
    badges = ["Day 1 Starter"]
    if any(b["burned_kcal"] >= 150 for b in burns):
        badges.append("Samosa Slayer")
    if protein_g >= 45:
        badges.append("Protein Pro")
    if profile["streak_days"] >= 3:
        badges.append("3-Day Gym Streak")

    return {
        "profile": {
            **profile,
            "level": level,
            "next_level_xp": level * 250,
            "shield_hp": shield_hp,
            "badges": badges,
        },
        "summary": {
            "consumed_kcal": consumed_kcal,
            "burned_kcal": burned_kcal,
            "net_kcal": net_kcal,
            "daily_target_kcal": target,
            "remaining_kcal": remaining_kcal,
            "surplus_kcal": surplus_kcal,
            "protein_g": protein_g,
            "carbs_g": carbs_g,
            "fats_g": fats_g,
        },
        "burn_quests": calculate_burn_quests(surplus_kcal, profile["weight_kg"]),
        "smart_swaps": get_smart_meal_swaps(remaining_kcal),
        "meals": meals,
        "burns": burns,
        "supported_languages": SUPPORTED_LANGUAGES,
    }


def parse_meal_with_sarvam(meal_text: str, language: str, dietary_pref: str) -> dict:
    norm_key = hashlib.sha256(f"{meal_text.strip().lower()}|{dietary_pref}".encode()).hexdigest()
    conn = get_db()
    cur = conn.cursor()
    cached = cur.execute("SELECT response_json FROM meal_cache WHERE cache_key = ?", (norm_key,)).fetchone()
    if cached:
        conn.close()
        data = json.loads(cached["response_json"])
        data["cached"] = True
        return data

    client = get_sarvam_client()
    prompt_variants = [
        [
            {"role": "system", "content": "Return ONLY a single JSON object. No markdown, no explanation."},
            {
                "role": "user",
                "content": (
                    f"Meal: {meal_text} | Diet: {dietary_pref} | Lang: {language}\n"
                    'Schema: {"item":"...","calories":0,"protein_g":0.0,"carbs_g":0.0,"fats_g":0.0,"coach_tip":"<12 words Hinglish>"}'
                ),
            },
        ],
        [
            {"role": "system", "content": "Output only one JSON object with realistic Indian nutrition numbers. Never use placeholders."},
            {
                "role": "user",
                "content": f"Estimate calories, protein_g, carbs_g, fats_g, item, and short Hinglish coach_tip for: {meal_text}",
            },
        ],
    ]

    parsed = None
    for messages in prompt_variants:
        try:
            response = client.chat.completions(
                model="sarvam-105b",
                messages=messages,
                max_tokens=1600,
                temperature=0.1,
            )
        except Exception as exc:
            print(f"[CHAT ERROR] {type(exc).__name__}: {exc}")
            continue

        msg = response.choices[0].message
        content = (msg.content or "").strip()
        reasoning = (getattr(msg, "reasoning_content", None) or "").strip()
        for candidate in (content, reasoning):
            if not candidate:
                continue
            try:
                parsed = extract_json_object(candidate)
                break
            except HTTPException:
                continue
        if parsed is not None:
            break

    if parsed is None:
        parsed = fallback_meal_estimate(meal_text)
    else:
        parsed.setdefault("item", meal_text.strip())
        parsed.setdefault("calories", 300)
        parsed.setdefault("protein_g", 8.0)
        parsed.setdefault("carbs_g", 40.0)
        parsed.setdefault("fats_g", 10.0)
        parsed.setdefault("coach_tip", "Logged! Keep balancing macros.")
        parsed["fallback"] = False

    parsed["cached"] = False
    cur.execute(
        "INSERT OR REPLACE INTO meal_cache (cache_key, response_json) VALUES (?, ?)",
        (norm_key, json.dumps(parsed)),
    )
    conn.commit()
    conn.close()
    return parsed


def synthesize_coach_voice(text: str, language_code: str) -> tuple[Optional[str], Optional[str]]:
    speaker = TTS_SPEAKER_BY_LANG.get(language_code, "kavya_hi_conversational")
    target_lang = language_code if language_code in TTS_SPEAKER_BY_LANG else "hi-IN"
    try:
        client = get_sarvam_client()
        tts = client.text_to_speech.convert(
            text=text[:240],
            language_code=target_lang,
            model="bulbul:v4-flash",
            speaker=speaker,
            output_audio_codec="wav",
        )
        audios = getattr(tts, "audios", None) or []
        if audios:
            return audios[0], None
        return None, "bulbul:v4-flash returned empty audios list"
    except Exception as exc:
        err = f"{type(exc).__name__}: {exc}"
        print(f"[TTS ERROR] speaker={speaker} lang={target_lang}: {err}")
        return None, err


class MealRequest(BaseModel):
    meal_text: str
    language: str = "hi-IN"
    speak_reply: bool = True


class CompleteQuestRequest(BaseModel):
    exercise: str
    minutes: int
    burned_kcal: int
    xp_reward: int = 50


@app.get("/")
def health():
    return {
        "app": "Spottr",
        "status": "Day 3 Gamified Live",
        "sarvam_products": ["sarvam-105b", "saaras:v4", "bulbul:v4-flash"],
        "supported_indian_languages": [l["code"] for l in SUPPORTED_LANGUAGES],
    }


@app.get("/api/dashboard")
def get_dashboard():
    return build_dashboard_state()


@app.post("/api/log-meal")
def log_meal(req: MealRequest):
    meal_text = (req.meal_text or "").strip()
    if not meal_text:
        raise HTTPException(status_code=422, detail="meal_text must not be empty.")

    conn = get_db()
    profile = dict(conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone())
    conn.close()

    parsed = parse_meal_with_sarvam(meal_text, req.language, profile["dietary_pref"])

    conn = get_db()
    conn.execute(
        """
        INSERT INTO daily_logs (log_date, item, calories, protein_g, carbs_g, fats_g, source, coach_tip)
        VALUES (?, ?, ?, ?, ?, ?, 'text', ?)
        """,
        (
            date.today().isoformat(),
            parsed["item"],
            int(parsed["calories"]),
            float(parsed.get("protein_g", 0)),
            float(parsed.get("carbs_g", 0)),
            float(parsed.get("fats_g", 0)),
            parsed.get("coach_tip", ""),
        ),
    )
    conn.execute("UPDATE user_profile SET xp = xp + 15 WHERE id = 1")
    conn.commit()
    conn.close()

    state = build_dashboard_state()
    surplus = state["summary"]["surplus_kcal"]
    if surplus > 0 and state["burn_quests"]:
        top_quest = state["burn_quests"][0]
        spoken_text = (
            f"Logged {parsed['item']}, {parsed['calories']} calories. "
            f"You are {surplus} calories over. Do {top_quest['minutes']} minutes of {top_quest['exercise']} for {top_quest['xp_reward']} XP!"
        )
    else:
        spoken_text = f"Logged {parsed['item']}, {parsed['calories']} calories. {parsed.get('coach_tip', 'Great job staying on target!')}"

    audio_base64, audio_error = (
        synthesize_coach_voice(spoken_text, req.language) if req.speak_reply else (None, None)
    )

    return {
        "logged_meal": parsed,
        "coach_message": spoken_text,
        "audio_base64": audio_base64,
        "audio_error": audio_error,
        "state": state,
    }


@app.post("/api/voice-log")
async def voice_log(
    audio: UploadFile = File(...),
    language: str = Form("hi-IN"),
):
    audio_bytes = await audio.read()
    if len(audio_bytes) < 100:
        raise HTTPException(status_code=400, detail="Audio clip too short. Speak for at least 1 second.")

    suffix = Path(audio.filename or "meal.wav").suffix or ".wav"
    client = get_sarvam_client()
    tmp_path: Optional[str] = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name

        with open(tmp_path, "rb") as f:
            stt_response = client.speech_to_text.transcribe(
                file=f,
                model="saaras:v4",
                mode="codemix",
                language_code=language,
            )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Sarvam STT error: {type(exc).__name__}: {exc}")
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

    transcript = (getattr(stt_response, "transcript", "") or "").strip()
    cleaned_transcript = transcript.strip(" .।,!?")
    if len(cleaned_transcript) < 3 or cleaned_transcript.lower() in {"हाँ", "haan", "yes", "no"}:
        raise HTTPException(
            status_code=400,
            detail=f"No clear meal detected in audio (heard: '{transcript}'). Say a meal like '1 samosa aur chai'.",
        )

    result = log_meal(MealRequest(meal_text=transcript, language=language, speak_reply=True))
    result["transcript"] = transcript
    return result


@app.post("/api/scan-meal")
async def scan_meal(
    image: UploadFile = File(...),
    language: str = Form("hi-IN"),
):
    img_bytes = await image.read()
    if not img_bytes:
        raise HTTPException(status_code=400, detail="Empty image upload.")

    conn = get_db()
    profile = dict(conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone())
    conn.close()

    mime_type = image.content_type or ("image/png" if (image.filename or "").lower().endswith(".png") else "image/jpeg")
    vision = analyze_plate_with_gemini(img_bytes, mime_type, language, profile["dietary_pref"])

    if vision:
        conn = get_db()
        conn.execute(
            """
            INSERT INTO daily_logs (log_date, item, calories, protein_g, carbs_g, fats_g, source, coach_tip)
            VALUES (?, ?, ?, ?, ?, ?, 'vision', ?)
            """,
            (
                date.today().isoformat(),
                vision["item"],
                int(vision["calories"]),
                float(vision.get("protein_g", 0)),
                float(vision.get("carbs_g", 0)),
                float(vision.get("fats_g", 0)),
                vision.get("coach_tip", ""),
            ),
        )
        conn.execute("UPDATE user_profile SET xp = xp + 15 WHERE id = 1")
        conn.commit()
        conn.close()

        state = build_dashboard_state()
        coach_msg = f"Vision scan ({image.filename or 'plate.jpg'}): {vision['item']} (~{vision['calories']} kcal). {vision['coach_tip']}"
        audio_base64, audio_error = synthesize_coach_voice(coach_msg, language)
        return {
            "logged_meal": vision,
            "coach_message": coach_msg,
            "audio_base64": audio_base64,
            "audio_error": audio_error,
            "state": state,
        }

    prompt_desc = f"Uploaded meal photo ({image.filename or 'plate.jpg'}, {len(img_bytes)} bytes)"
    result = log_meal(MealRequest(meal_text=prompt_desc, language=language, speak_reply=False))
    result["coach_message"] = (
        f"Image received ({image.filename or 'plate.jpg'}). Estimated {result['logged_meal']['calories']} kcal "
        "(Sarvam /v1/chat/completions rejects image arrays; set GEMINI_API_KEY for vision scans)."
    )
    return result


@app.post("/api/complete-quest")
def complete_quest(req: CompleteQuestRequest):
    exercise = (req.exercise or "").strip()
    if not exercise:
        raise HTTPException(status_code=422, detail="exercise must not be empty.")
    if req.minutes <= 0:
        raise HTTPException(status_code=422, detail="minutes must be greater than 0.")
    if req.burned_kcal < 0:
        raise HTTPException(status_code=422, detail="burned_kcal must be non-negative.")
    if req.xp_reward < 0:
        raise HTTPException(status_code=422, detail="xp_reward must be non-negative.")

    conn = get_db()
    conn.execute(
        """
        INSERT INTO burn_logs (log_date, exercise, minutes, burned_kcal, xp_earned)
        VALUES (?, ?, ?, ?, ?)
        """,
        (date.today().isoformat(), exercise, req.minutes, req.burned_kcal, req.xp_reward),
    )
    conn.execute("UPDATE user_profile SET xp = xp + ? WHERE id = 1", (req.xp_reward,))
    conn.commit()
    conn.close()

    state = build_dashboard_state()
    spoken_text = f"Quest complete! You burned {req.burned_kcal} calories and earned {req.xp_reward} Gym XP!"
    audio_base64, audio_error = synthesize_coach_voice(spoken_text, state["profile"]["preferred_lang"])

    return {
        "coach_message": spoken_text,
        "audio_base64": audio_base64,
        "audio_error": audio_error,
        "state": state,
    }