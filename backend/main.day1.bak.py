import os
import json
import base64
import hashlib
import sqlite3
from datetime import date
from typing import Optional
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from sarvamai import SarvamAI
from openai import OpenAI

load_dotenv()

app = FastAPI(title="Spottr API — Gamified Multilingual Voice Gym & Calorie Coach")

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

DB_PATH = os.path.join(os.path.dirname(__file__), "spottr.db")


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
        raise HTTPException(status_code=500, detail="SARVAM_API_KEY not configured in .env")
    return SarvamAI(api_subscription_key=api_key)


def get_token_factory_client() -> OpenAI:
    api_key = os.getenv("SARVAM_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="SARVAM_API_KEY not configured in .env")
    return OpenAI(api_key=api_key, base_url="https://api.sarvam.ai/v1")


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


def get_smart_meal_swaps(remaining_kcal: int, dietary_pref: str):
    if remaining_kcal <= 0:
        return [
            {"meal": "Jeera Ajwain Warm Water + Cucumber Slices", "kcal": 35, "protein_g": 1.5, "tag": "Zero-Surplus Detox"},
            {"meal": "Clear Vegetable Soup (No Cornstarch)", "kcal": 75, "protein_g": 3.0, "tag": "Light Recovery"},
        ]
    if remaining_kcal <= 350:
        return [
            {"meal": "1 Bowl Masoor Dal + Kachumber Salad", "kcal": 190, "protein_g": 11.0, "tag": "High-Protein Light Dinner"},
            {"meal": "1 Besan / Suji Chilla + Mint Chutney", "kcal": 175, "protein_g": 8.5, "tag": "Preference Match"},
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
        "smart_swaps": get_smart_meal_swaps(remaining_kcal, profile["dietary_pref"]),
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
    prompt = (
        f"User dietary preference: {dietary_pref}. "
        f"Extract nutrition for this Indian/Hinglish meal: '{meal_text}'. "
        "Reply ONLY with valid JSON: "
        '{"item": string, "calories": int, "protein_g": float, "carbs_g": float, "fats_g": float, "coach_tip": string}'
    )

    response = client.chat.completions(
        model="sarvam-105b",
        messages=[
            {
                "role": "system",
                "content": "You are Spottr, a supportive Indian gym & nutrition coach. Keep coach_tip under 18 words in motivating Hinglish. Output raw JSON only.",
            },
            {"role": "user", "content": prompt},
        ],
        max_tokens=200,
        temperature=0.2,
    )

    raw = response.choices[0].message.content.strip()
    raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    parsed = json.loads(raw)
    parsed["cached"] = False

    cur.execute(
        "INSERT OR REPLACE INTO meal_cache (cache_key, response_json) VALUES (?, ?)",
        (norm_key, json.dumps(parsed)),
    )
    conn.commit()
    conn.close()
    return parsed


def synthesize_coach_voice(text: str, language_code: str) -> Optional[str]:
    try:
        client = get_sarvam_client()
        tts = client.text_to_speech.convert(
            text=text[:240],
            target_language_code=language_code if any(l["code"] == language_code for l in SUPPORTED_LANGUAGES) else "hi-IN",
            model="bulbul:v4-flash",
            speaker="anushka",
        )
        if hasattr(tts, "audios") and tts.audios:
            return tts.audios[0]
    except Exception:
        return None
    return None


class ProfileUpdate(BaseModel):
    weight_kg: float = 58.0
    daily_target_kcal: int = 1700
    dietary_pref: str = "Vegetarian (No Egg, Low Sugar)"
    preferred_lang: str = "hi-IN"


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
        "sarvam_products": ["sarvam-105b", "saaras:v4", "bulbul:v4-flash", "token-factory-vision"],
        "supported_indian_languages": [l["code"] for l in SUPPORTED_LANGUAGES],
    }


@app.get("/api/dashboard")
def get_dashboard():
    return build_dashboard_state()


@app.post("/api/profile")
def update_profile(req: ProfileUpdate):
    conn = get_db()
    conn.execute(
        """
        UPDATE user_profile
        SET weight_kg = ?, daily_target_kcal = ?, dietary_pref = ?, preferred_lang = ?
        WHERE id = 1
        """,
        (req.weight_kg, req.daily_target_kcal, req.dietary_pref, req.preferred_lang),
    )
    conn.commit()
    conn.close()
    return build_dashboard_state()


@app.post("/api/log-meal")
def log_meal(req: MealRequest):
    conn = get_db()
    profile = dict(conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone())
    conn.close()

    parsed = parse_meal_with_sarvam(req.meal_text, req.language, profile["dietary_pref"])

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
            f"You are {surplus} calories over. Do {top_quest['minutes']} minutes of {top_quest['exercise']} to earn {top_quest['xp_reward']} XP!"
        )
    else:
        spoken_text = f"Logged {parsed['item']}, {parsed['calories']} calories. {parsed.get('coach_tip', 'Great job staying on target!')}"

    audio_base64 = synthesize_coach_voice(spoken_text, req.language) if req.speak_reply else None

    return {
        "logged_meal": parsed,
        "coach_message": spoken_text,
        "audio_base64": audio_base64,
        "state": state,
    }


@app.post("/api/voice-log")
async def voice_log(
    audio: UploadFile = File(...),
    language: str = Form("hi-IN"),
):
    audio_bytes = await audio.read()
    client = get_sarvam_client()

    stt_response = client.speech_to_text.transcribe(
        file=(audio.filename or "meal.webm", audio_bytes, audio.content_type or "audio/webm"),
        model="saaras:v4",
        mode="codemix",
        language_code=language,
    )
    transcript = getattr(stt_response, "transcript", "").strip()
    if not transcript:
        raise HTTPException(status_code=400, detail="Could not transcribe audio. Try speaking clearly.")

    result = log_meal(MealRequest(meal_text=transcript, language=language, speak_reply=True))
    result["transcript"] = transcript
    return result


@app.post("/api/scan-meal")
async def scan_meal(
    image: UploadFile = File(...),
    language: str = Form("hi-IN"),
):
    img_bytes = await image.read()
    img_hash = hashlib.sha256(img_bytes).hexdigest()

    conn = get_db()
    cached = conn.execute("SELECT response_json FROM meal_cache WHERE cache_key = ?", (img_hash,)).fetchone()
    conn.close()

    if cached:
        parsed = json.loads(cached["response_json"])
        parsed["cached"] = True
    else:
        b64_img = base64.b64encode(img_bytes).decode("utf-8")
        mime = image.content_type or "image/jpeg"
        tf_client = get_token_factory_client()

        vision_res = tf_client.chat.completions.create(
            model="gemma4",
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": (
                                "Identify this Indian food plate or nutrition label and estimate total calories and macros. "
                                "Reply ONLY with raw JSON: "
                                '{"item": string, "calories": int, "protein_g": float, "carbs_g": float, "fats_g": float, "coach_tip": string}'
                            ),
                        },
                        {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64_img}"}},
                    ],
                }
            ],
            max_tokens=220,
            temperature=0.2,
        )
        raw = vision_res.choices[0].message.content.strip()
        raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        parsed = json.loads(raw)
        parsed["cached"] = False

        conn = get_db()
        conn.execute(
            "INSERT OR REPLACE INTO meal_cache (cache_key, response_json) VALUES (?, ?)",
            (img_hash, json.dumps(parsed)),
        )
        conn.commit()
        conn.close()

    conn = get_db()
    conn.execute(
        """
        INSERT INTO daily_logs (log_date, item, calories, protein_g, carbs_g, fats_g, source, coach_tip)
        VALUES (?, ?, ?, ?, ?, ?, 'vision', ?)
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
    conn.execute("UPDATE user_profile SET xp = xp + 25 WHERE id = 1")
    conn.commit()
    conn.close()

    state = build_dashboard_state()
    spoken_text = f"Scanned {parsed['item']}, {parsed['calories']} calories. {parsed.get('coach_tip', '')}"
    audio_base64 = synthesize_coach_voice(spoken_text, language)

    return {
        "logged_meal": parsed,
        "coach_message": spoken_text,
        "audio_base64": audio_base64,
        "state": state,
    }


@app.post("/api/complete-quest")
def complete_quest(req: CompleteQuestRequest):
    conn = get_db()
    conn.execute(
        """
        INSERT INTO burn_logs (log_date, exercise, minutes, burned_kcal, xp_earned)
        VALUES (?, ?, ?, ?, ?)
        """,
        (date.today().isoformat(), req.exercise, req.minutes, req.burned_kcal, req.xp_reward),
    )
    conn.execute("UPDATE user_profile SET xp = xp + ? WHERE id = 1", (req.xp_reward,))
    conn.commit()
    conn.close()

    state = build_dashboard_state()
    spoken_text = f"Quest complete! You burned {req.burned_kcal} calories and earned {req.xp_reward} Gym XP!"
    audio_base64 = synthesize_coach_voice(spoken_text, state["profile"]["preferred_lang"])

    return {
        "coach_message": spoken_text,
        "audio_base64": audio_base64,
        "state": state,
    }
