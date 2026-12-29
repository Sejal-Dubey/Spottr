import json
import os
import sqlite3
from datetime import date
from pathlib import Path
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = os.getenv("SPOTTR_COACH_DB_PATH", str(BASE_DIR / "spottr_coach.db"))
SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "").strip()
SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions"

coach_router = APIRouter(prefix="/api/coach", tags=["coach"])


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def _fallback_plan(
    goal_type: str,
    target_delta: str,
    diet_preference: str,
    daily_calorie_target: int,
    protein_target_g: int,
    step_target: int,
    workout_days: int,
) -> Dict[str, Any]:
    diet_l = diet_preference.lower()
    no_egg = ("no egg" in diet_l) or (diet_l == "veg") or ("vegetarian" in diet_l and "egg" not in diet_l)

    if no_egg:
        proteins = ["Paneer", "Soya chunks", "Moong dal", "Hung curd", "Roasted chana"]
        breakfast = "Suji / moong dal chilla + hung curd"
        dinner = "Paneer or soya bhurji + 1 phulka + cucumber salad"
    elif "egg" in diet_l and "non" not in diet_l:
        proteins = ["Whole eggs / egg whites", "Paneer", "Dal", "Curd", "Soya chunks"]
        breakfast = "Veggie omelette + 2 multigrain rotis"
        dinner = "Egg bhurji or tofu stir-fry + 1 roti"
    else:
        proteins = ["Chicken breast", "Eggs", "Paneer / tofu", "Dal", "Greek curd"]
        breakfast = "High-protein bowl or eggs + toast"
        dinner = "Grilled chicken/paneer + veggies + small rice"

    split = [
        {"day": "Day 1", "focus": "Upper Push + Core", "exercises": ["Incline DB Press 3x10", "Overhead Press 3x10", "Plank 3x45s"]},
        {"day": "Day 2", "focus": "Lower Body + Glutes", "exercises": ["Goblet Squat 4x10", "RDL 3x10", "Walking Lunges 2x12/leg"]},
        {"day": "Day 3", "focus": "Pull + Back Posture", "exercises": ["Lat Pulldown 3x10", "Seated Row 3x10", "Face Pulls 3x15"]},
    ]
    if workout_days >= 4:
        split.append({"day": "Day 4", "focus": "Full Body Conditioning", "exercises": ["Kettlebell Swings 3x15", "Incline Walk 20m", "Dead Bug 3x10/side"]})
    if workout_days >= 5:
        split.append({"day": "Day 5", "focus": "Arms, Shoulders & Steps", "exercises": ["Lateral Raises 4x15", "Curl/Tricep Superset 3x12", "Brisk Walk 20m"]})

    return {
        "summary": f"{goal_type} ({target_delta}) · {daily_calorie_target} kcal · {protein_target_g}g protein · {step_target:,} steps/day",
        "workout_split": split,
        "diet_blueprint": {
            "breakfast": breakfast,
            "lunch": "2 phulka roti + dal/rajma + sabzi + salad",
            "snack": "Roasted chana or chaas + fruit",
            "dinner": dinner,
        },
        "grocery_list": {
            "Protein": proteins,
            "Grains": ["Whole wheat atta", "Rolled oats", "Poha", "Aged/brown rice"],
            "Produce": ["Palak", "Bhindi", "Tomatoes", "Cucumbers", "Lemons"],
            "Pantry": ["Oil spray", "Jeera", "Garam masala", "Curd"],
        },
    }


def init_coach_db() -> None:
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS coach_profiles (
            username TEXT PRIMARY KEY,
            pin TEXT NOT NULL,
            language TEXT DEFAULT 'Hinglish',
            goal_type TEXT DEFAULT 'Lose Weight & Inches',
            target_delta TEXT DEFAULT '-3 kg / -1.5 inches in 6 weeks',
            diet_preference TEXT DEFAULT 'Veg (No Egg)',
            weight_kg REAL DEFAULT 58.0,
            daily_calorie_target INTEGER DEFAULT 1700,
            protein_target_g INTEGER DEFAULT 90,
            step_target INTEGER DEFAULT 9000,
            workout_days INTEGER DEFAULT 4,
            steps_today INTEGER DEFAULT 0,
            workout_done_today INTEGER DEFAULT 0,
            checkin_date TEXT DEFAULT '',
            streak_days INTEGER DEFAULT 3,
            xp INTEGER DEFAULT 180,
            plan_json TEXT DEFAULT '{}',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    today_str = date.today().isoformat()
    demo_plan = json.dumps(
        _fallback_plan("Lose Weight & Inches", "-3 kg / -1.5 inches in 6 weeks", "Veg (No Egg)", 1700, 90, 9000, 4)
    )
    cur.execute("""
        INSERT OR IGNORE INTO coach_profiles (
            username, pin, language, goal_type, target_delta, diet_preference,
            weight_kg, daily_calorie_target, protein_target_g, step_target,
            workout_days, steps_today, workout_done_today, checkin_date,
            streak_days, xp, plan_json
        ) VALUES (?, '1234', 'Hinglish', 'Lose Weight & Inches', '-3 kg / -1.5 inches in 6 weeks',
                  'Veg (No Egg)', 58.0, 1700, 90, 9000, 4, 4200, 0, ?, 3, 180, ?)
    """, ("demo_athlete", today_str, demo_plan))
    conn.commit()
    conn.close()


init_coach_db()


def _serialize_profile(row: sqlite3.Row) -> Dict[str, Any]:
    data = dict(row)
    data.pop("pin", None)
    today_str = date.today().isoformat()
    if data.get("checkin_date") != today_str:
        data["steps_today"] = 0
        data["workout_done_today"] = 0
        data["checkin_date"] = today_str
    raw_plan = data.pop("plan_json", "{}") or "{}"
    try:
        parsed_plan = json.loads(raw_plan)
        if not isinstance(parsed_plan, dict):
            parsed_plan = {}
    except Exception:
        parsed_plan = {}
    if not parsed_plan.get("workout_split"):
        parsed_plan = _fallback_plan(
            data["goal_type"],
            data["target_delta"],
            data["diet_preference"],
            data["daily_calorie_target"],
            data["protein_target_g"],
            data["step_target"],
            data["workout_days"],
        )
    data["plan"] = parsed_plan
    return data


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=40)
    pin: str = Field(default="1234", min_length=4, max_length=12)


class PlanRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=40)
    pin: str = Field(default="1234", min_length=4, max_length=12)
    language: str = "Hinglish"
    goal_type: str = "Lose Weight & Inches"
    target_delta: str = "-3 kg / -1.5 inches in 6 weeks"
    diet_preference: str = "Veg (No Egg)"
    weight_kg: float = Field(default=58.0, ge=30, le=250)
    daily_calorie_target: int = Field(default=1700, ge=900, le=5000)
    protein_target_g: int = Field(default=90, ge=20, le=350)
    step_target: int = Field(default=9000, ge=1000, le=40000)
    workout_days: int = Field(default=4, ge=1, le=7)


class CheckinRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=40)
    steps_completed: int = Field(..., ge=0, le=100000)
    workout_done: bool = False


class RestoreRequest(BaseModel):
    profile: Dict[str, Any]


def _extract_json(text: str) -> Optional[Dict[str, Any]]:
    cleaned = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        obj = json.loads(cleaned[start : end + 1])
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


async def _generate_plan(req: PlanRequest) -> Dict[str, Any]:
    fallback = _fallback_plan(
        req.goal_type,
        req.target_delta,
        req.diet_preference,
        req.daily_calorie_target,
        req.protein_target_g,
        req.step_target,
        req.workout_days,
    )
    if not SARVAM_API_KEY:
        return fallback

    prompt = (
        "Return STRICT JSON only with keys: summary (string), workout_split (list of {day, focus, exercises[]}), "
        "diet_blueprint ({breakfast, lunch, snack, dinner}), grocery_list ({Protein[], Grains[], Produce[], Pantry[]}). "
        f"Profile: lang={req.language}, goal={req.goal_type}, target={req.target_delta}, diet={req.diet_preference}, "
        f"weight_kg={req.weight_kg}, kcal={req.daily_calorie_target}, protein_g={req.protein_target_g}, "
        f"steps={req.step_target}, gym_days={req.workout_days}. Strictly honor diet preference."
    )
    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(
                SARVAM_CHAT_URL,
                headers={"Authorization": f"Bearer {SARVAM_API_KEY}", "Content-Type": "application/json"},
                json={
                    "model": "sarvam-105b",
                    "messages": [
                        {"role": "system", "content": "Output valid JSON only. No prose."},
                        {"role": "user", "content": prompt},
                    ],
                    "temperature": 0.2,
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"].get("content") or ""
            parsed = _extract_json(content)
            if parsed and isinstance(parsed.get("workout_split"), list) and isinstance(parsed.get("grocery_list"), dict):
                return parsed
    except Exception as exc:
        print(f"[COACH PLAN FALLBACK] {type(exc).__name__}: {exc}")
    return fallback


@coach_router.post("/login")
def login(req: LoginRequest):
    init_coach_db()
    uname = req.username.strip().lower()
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    if row is None:
        plan = _fallback_plan("Lose Weight & Inches", "-3 kg / -1.5 inches in 6 weeks", "Veg (No Egg)", 1700, 90, 9000, 4)
        cur.execute("""
            INSERT INTO coach_profiles (username, pin, checkin_date, plan_json)
            VALUES (?, ?, ?, ?)
        """, (uname, req.pin, date.today().isoformat(), json.dumps(plan)))
        conn.commit()
        row = cur.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    elif row["pin"] != req.pin:
        conn.close()
        raise HTTPException(status_code=401, detail="Invalid PIN for this athlete profile.")
    conn.close()
    return {"profile": _serialize_profile(row)}


@coach_router.post("/plan")
async def create_or_update_plan(req: PlanRequest):
    init_coach_db()
    uname = req.username.strip().lower()
    plan = await _generate_plan(req)
    conn = get_conn()
    cur = conn.cursor()
    existing = cur.execute("SELECT pin, streak_days, xp, steps_today, workout_done_today, checkin_date FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    pin = existing["pin"] if existing else req.pin
    streak = existing["streak_days"] if existing else 1
    xp = existing["xp"] if existing else 100
    today_str = date.today().isoformat()
    steps_today = existing["steps_today"] if existing and existing["checkin_date"] == today_str else 0
    workout_done = existing["workout_done_today"] if existing and existing["checkin_date"] == today_str else 0

    cur.execute("""
        INSERT INTO coach_profiles (
            username, pin, language, goal_type, target_delta, diet_preference,
            weight_kg, daily_calorie_target, protein_target_g, step_target,
            workout_days, steps_today, workout_done_today, checkin_date,
            streak_days, xp, plan_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(username) DO UPDATE SET
            language=excluded.language,
            goal_type=excluded.goal_type,
            target_delta=excluded.target_delta,
            diet_preference=excluded.diet_preference,
            weight_kg=excluded.weight_kg,
            daily_calorie_target=excluded.daily_calorie_target,
            protein_target_g=excluded.protein_target_g,
            step_target=excluded.step_target,
            workout_days=excluded.workout_days,
            steps_today=excluded.steps_today,
            workout_done_today=excluded.workout_done_today,
            checkin_date=excluded.checkin_date,
            plan_json=excluded.plan_json,
            updated_at=CURRENT_TIMESTAMP
    """, (
        uname, pin, req.language, req.goal_type, req.target_delta, req.diet_preference,
        req.weight_kg, req.daily_calorie_target, req.protein_target_g, req.step_target,
        req.workout_days, steps_today, workout_done, today_str, streak, xp, json.dumps(plan),
    ))
    conn.commit()
    row = cur.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    conn.close()
    return {"profile": _serialize_profile(row)}


@coach_router.post("/checkin")
def checkin(req: CheckinRequest):
    init_coach_db()
    uname = req.username.strip().lower()
    today_str = date.today().isoformat()
    conn = get_conn()
    cur = conn.cursor()
    row = cur.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    if row is None:
        conn.close()
        raise HTTPException(status_code=404, detail="Profile not found. Sign in first.")

    prev_steps = row["steps_today"] if row["checkin_date"] == today_str else 0
    prev_workout = row["workout_done_today"] if row["checkin_date"] == today_str else 0

    xp_gain = 0
    streak_gain = 0
    if req.steps_completed >= row["step_target"] and prev_steps < row["step_target"]:
        xp_gain += 40
    if req.workout_done and not prev_workout:
        xp_gain += 60
        streak_gain = 1

    new_workout = 1 if (req.workout_done or prev_workout) else 0
    cur.execute("""
        UPDATE coach_profiles
        SET steps_today = ?, workout_done_today = ?, checkin_date = ?,
            xp = xp + ?, streak_days = streak_days + ?, updated_at = CURRENT_TIMESTAMP
        WHERE username = ?
    """, (req.steps_completed, new_workout, today_str, xp_gain, streak_gain, uname))
    conn.commit()
    updated = cur.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    conn.close()

    remaining = max(0, updated["step_target"] - req.steps_completed)
    nudge = (
        f"{remaining:,} steps left to hit today's target. Keep the streak alive!"
        if remaining > 0
        else f"Step target hit! Streak: {updated['streak_days']} days (+{xp_gain} XP)."
    )
    return {"xp_gained": xp_gain, "nudge": nudge, "profile": _serialize_profile(updated)}


@coach_router.post("/restore")
def restore_snapshot(req: RestoreRequest):
    init_coach_db()
    p = req.profile or {}
    uname = str(p.get("username") or "demo_athlete").strip().lower()
    today_str = date.today().isoformat()
    plan = p.get("plan") if isinstance(p.get("plan"), dict) else {}
    if not plan.get("workout_split"):
        plan = _fallback_plan(
            str(p.get("goal_type") or "Lose Weight & Inches"),
            str(p.get("target_delta") or "-3 kg / -1.5 inches in 6 weeks"),
            str(p.get("diet_preference") or "Veg (No Egg)"),
            int(p.get("daily_calorie_target") or 1700),
            int(p.get("protein_target_g") or 90),
            int(p.get("step_target") or 9000),
            int(p.get("workout_days") or 4),
        )
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO coach_profiles (
            username, pin, language, goal_type, target_delta, diet_preference,
            weight_kg, daily_calorie_target, protein_target_g, step_target,
            workout_days, steps_today, workout_done_today, checkin_date,
            streak_days, xp, plan_json, updated_at
        ) VALUES (?, '1234', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(username) DO UPDATE SET
            language=excluded.language,
            goal_type=excluded.goal_type,
            target_delta=excluded.target_delta,
            diet_preference=excluded.diet_preference,
            weight_kg=excluded.weight_kg,
            daily_calorie_target=excluded.daily_calorie_target,
            protein_target_g=excluded.protein_target_g,
            step_target=excluded.step_target,
            workout_days=excluded.workout_days,
            steps_today=excluded.steps_today,
            workout_done_today=excluded.workout_done_today,
            checkin_date=excluded.checkin_date,
            streak_days=excluded.streak_days,
            xp=excluded.xp,
            plan_json=excluded.plan_json,
            updated_at=CURRENT_TIMESTAMP
    """, (
        uname,
        str(p.get("language") or "Hinglish"),
        str(p.get("goal_type") or "Lose Weight & Inches"),
        str(p.get("target_delta") or "-3 kg / -1.5 inches in 6 weeks"),
        str(p.get("diet_preference") or "Veg (No Egg)"),
        float(p.get("weight_kg") or 58.0),
        int(p.get("daily_calorie_target") or 1700),
        int(p.get("protein_target_g") or 90),
        int(p.get("step_target") or 9000),
        int(p.get("workout_days") or 4),
        int(p.get("steps_today") or 0),
        1 if p.get("workout_done_today") else 0,
        today_str,
        int(p.get("streak_days") or 1),
        int(p.get("xp") or 100),
        json.dumps(plan),
    ))
    conn.commit()
    row = cur.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    conn.close()
    return {"profile": _serialize_profile(row)}

class NudgeRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=40)
    language_code: str = "hi-IN"


@coach_router.post("/nudge")
def coach_nudge(req: NudgeRequest):
    init_coach_db()
    uname = req.username.strip().lower()
    conn = get_conn()
    row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
    conn.close()
    if row is None:
        raise HTTPException(status_code=404, detail="Profile not found.")

    profile = _serialize_profile(row)
    remaining_steps = max(0, int(profile["step_target"]) - int(profile["steps_today"]))
    gym_status = "Gym done" if profile["workout_done_today"] else f"{profile['workout_days']}x/wk gym pending"
    spoken_text = (
        f"{profile['streak_days']} day streak, {profile['xp']} XP. "
        f"{remaining_steps} steps left today. {gym_status}."
    )

    audio_base64 = None
    audio_error = None
    try:
        from main import synthesize_coach_voice
        audio_base64, audio_error = synthesize_coach_voice(spoken_text, req.language_code)
    except Exception as exc:
        audio_error = f"{type(exc).__name__}: {exc}"

    return {
        "nudge": spoken_text,
        "audio_base64": audio_base64,
        "audio_error": audio_error,
        "profile": profile,
    }