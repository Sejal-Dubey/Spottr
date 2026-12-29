from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/coach", tags=["coach"])

DB_PATH = Path(os.getenv("SPOTTR_COACH_DB", Path(__file__).resolve().parent / "spottr_coach.db"))

NUTRIENT_PRESETS: Dict[str, Dict[str, Any]] = {
    "High Protein": {
        "ingredients": [
            "Soya chunks (50g)",
            "Low-fat paneer (200g)",
            "Moong dal / Sprouts",
            "Greek curd / Dahi",
            "Roasted chana",
        ],
        "meal_boost": "Add 40g soya/paneer bhurji + 1 bowl thick dal to hit protein targets without eggs.",
        "workout_note": "Progressive overload compound sets (3x10-12) to maximize muscle protein synthesis.",
    },
    "Iron & B12 (Veg Focus)": {
        "ingredients": [
            "Palak / Spinach bunch",
            "Rajma / Kala chana",
            "Pumpkin & sesame seeds",
            "Fortified nutritional yeast / Curd",
            "Jaggery & dates (small portion)",
        ],
        "meal_boost": "Pair palak/rajma with lemon juice (Vitamin C) to boost non-heme iron absorption.",
        "workout_note": "Moderate-volume strength + 10 min brisk walk to support oxygen transport & stamina.",
    },
    "High Fiber & Gut Health": {
        "ingredients": [
            "Oats / Dalia",
            "Bhindi & seasonal sabzi",
            "Chia / Flax seeds",
            "Cucumber & carrot salad",
            "Buttermilk (Chaas)",
        ],
        "meal_boost": "Start lunch and dinner with a raw kachumber salad + roasted flax/chia seeds.",
        "workout_note": "Core stability + 15 min post-meal brisk walk to improve insulin & gut motility.",
    },
    "Low Glycemic / Fat Loss": {
        "ingredients": [
            "Besan / Suji for chilla",
            "Tofu / Paneer cubes",
            "Lauki / Tori / Broccoli",
            "Almonds & walnuts (10g)",
            "Green tea / Black coffee",
        ],
        "meal_boost": "Swap refined carbs for besan chilla or multigrain roti with double sabzi.",
        "workout_note": "Circuit training + 20 min incline treadmill walk for steady fat oxidation.",
    },
}

REWARD_CATALOG: List[Dict[str, Any]] = [
    {
        "id": "protein_bar_150",
        "title": "₹150 Off Plant Protein Bar Box",
        "partner": "WholeTruth / YogaBar Demo Perk",
        "cost_xp": 200,
        "code": "SPOTTRBAR150",
        "tag": "Nutrition",
    },
    {
        "id": "shaker_350",
        "title": "Free Gym Shaker + Electrolytes Pack",
        "partner": "Spottr Gear Store",
        "cost_xp": 350,
        "code": "HYDRATE350",
        "tag": "Gear",
    },
    {
        "id": "gym_pass_500",
        "title": "7-Day Partner Gym / Cult Guest Pass",
        "partner": "Spottr Fitness Network",
        "cost_xp": 500,
        "code": "GYMPASS500",
        "tag": "Access",
    },
    {
        "id": "whey_tub_750",
        "title": "20% Off Veg Pea & Brown Rice Protein",
        "partner": "Cosmix / Origin Demo Perk",
        "cost_xp": 750,
        "code": "PROVEG20",
        "tag": "Supplement",
    },
]


def _get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def _has_col(row: sqlite3.Row, col: str) -> bool:
    return col in row.keys()


def init_coach_db() -> None:
    with _get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS coach_profiles (
                username TEXT PRIMARY KEY,
                pin TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT 'Hinglish',
                goal_type TEXT NOT NULL DEFAULT 'Lose Weight & Inches',
                target_delta TEXT NOT NULL DEFAULT '-3 kg / -1.5 inches in 6 weeks',
                diet_preference TEXT NOT NULL DEFAULT 'Veg (No Egg)',
                weight_kg REAL NOT NULL DEFAULT 58.0,
                daily_calorie_target INTEGER NOT NULL DEFAULT 1700,
                protein_target_g INTEGER NOT NULL DEFAULT 90,
                step_target INTEGER NOT NULL DEFAULT 9000,
                workout_days INTEGER NOT NULL DEFAULT 4,
                steps_today INTEGER NOT NULL DEFAULT 0,
                workout_done_today INTEGER NOT NULL DEFAULT 0,
                checkin_date TEXT NOT NULL DEFAULT '',
                streak_days INTEGER NOT NULL DEFAULT 3,
                xp INTEGER NOT NULL DEFAULT 180,
                plan_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                priority_nutrients_json TEXT DEFAULT '["High Protein"]',
                selected_ingredients_json TEXT DEFAULT '[]',
                burned_kcal_today INTEGER NOT NULL DEFAULT 0,
                workout_logs_json TEXT DEFAULT '[]',
                notifications_json TEXT DEFAULT '[]',
                redeemed_rewards_json TEXT DEFAULT '[]'
            )
            """
        )
        existing_cols = {
            row["name"] for row in conn.execute("PRAGMA table_info(coach_profiles)").fetchall()
        }
        migrations = {
            "pin": "TEXT NOT NULL DEFAULT ''",
            "checkin_date": "TEXT NOT NULL DEFAULT ''",
            "priority_nutrients_json": "TEXT DEFAULT '[\"High Protein\"]'",
            "selected_ingredients_json": "TEXT DEFAULT '[]'",
            "burned_kcal_today": "INTEGER NOT NULL DEFAULT 0",
            "workout_logs_json": "TEXT DEFAULT '[]'",
            "notifications_json": "TEXT DEFAULT '[]'",
            "redeemed_rewards_json": "TEXT DEFAULT '[]'",
        }
        for col, ddl in migrations.items():
            if col not in existing_cols:
                conn.execute(f"ALTER TABLE coach_profiles ADD COLUMN {col} {ddl}")
        conn.commit()


def _hash_pin(pin: str) -> str:
    return hashlib.sha256(f"spottr::{pin.strip()}".encode("utf-8")).hexdigest()


def _pin_matches(stored_pin: str, provided_pin: str) -> bool:
    cleaned = provided_pin.strip()
    return stored_pin == _hash_pin(cleaned) or stored_pin == cleaned


def _today_str() -> str:
    return dt.date.today().isoformat()


def _safe_json_list(raw: Any, fallback: List[str]) -> List[str]:
    if not raw:
        return list(fallback)
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else list(fallback)
    except Exception:
        return list(fallback)


def _build_dynamic_plan(
    goal_type: str,
    target_delta: str,
    diet_preference: str,
    kcal: int,
    protein_g: int,
    step_target: int,
    workout_days: int,
    priority_nutrients: List[str],
    selected_ingredients: List[str],
) -> Dict[str, Any]:
    nutrients = priority_nutrients or ["High Protein"]
    veg_strict = "no egg" in diet_preference.lower() or "veg" in diet_preference.lower()

    dynamic_protein = (
        ["Soya chunks", "Paneer (200g)", "Sprouted moong", "Thick dahi / Curd"]
        if veg_strict
        else ["Eggs / Chicken breast", "Paneer (200g)", "Sprouted moong", "Greek curd"]
    )
    nutrient_items: List[str] = []
    meal_notes: List[str] = []
    workout_notes: List[str] = []

    for n in nutrients:
        preset = NUTRIENT_PRESETS.get(n)
        if preset:
            nutrient_items.extend(preset["ingredients"])
            meal_notes.append(preset["meal_boost"])
            workout_notes.append(preset["workout_note"])

    if selected_ingredients:
        nutrient_items = list(dict.fromkeys(selected_ingredients + nutrient_items))

    base_splits = [
        {
            "day": "Day 1",
            "focus": "Upper Body Push + Core",
            "exercises": [
                "Incline Push-ups 3x12",
                "Dumbbell Shoulder Press 3x10",
                "Tricep Dips 3x12",
                "Plank Hold 3x45s",
            ],
        },
        {
            "day": "Day 2",
            "focus": "Lower Body & Glutes",
            "exercises": [
                "Goblet Squats 4x12",
                "Romanian Deadlifts 3x12",
                "Reverse Lunges 3x10/leg",
                "Calf Raises 3x15",
            ],
        },
        {
            "day": "Day 3",
            "focus": "Upper Pull & Posture",
            "exercises": [
                "Lat Pulldown / Band Rows 4x12",
                "Single-Arm Dumbbell Row 3x10",
                "Face Pulls 3x15",
                "Dead Bug Core 3x12",
            ],
        },
        {
            "day": "Day 4",
            "focus": "Full-Body Metabolic Finisher",
            "exercises": [
                "Kettlebell Swings 4x15",
                "Step-Ups 3x12/leg",
                "Mountain Climbers 3x30s",
                "20m Brisk Incline Walk",
            ],
        },
        {
            "day": "Day 5",
            "focus": "Core, Mobility & Conditioning",
            "exercises": [
                "Bicycle Crunches 3x20",
                "Glute Bridges 3x15",
                "Farmer Carries 3x40m",
                "15m Zone-2 Jog/Walk",
            ],
        },
    ]
    active_split = base_splits[: max(1, min(7, workout_days))]
    if workout_notes and active_split:
        active_split[0]["exercises"].append(f"Coach Focus: {workout_notes[0]}")

    pantry_hint = f" featuring {', '.join(selected_ingredients[:3])}" if selected_ingredients else ""
    nutrient_hint = f" · Nutrients: {', '.join(nutrients)}"

    return {
        "summary": f"{goal_type} ({target_delta}) · {kcal} kcal · {protein_g}g protein · {step_target:,} steps/day{nutrient_hint}",
        "priority_nutrients": nutrients,
        "selected_ingredients": selected_ingredients,
        "workout_split": active_split,
        "diet_blueprint": {
            "breakfast": f"2 Besan/Suji chilla stuffed with paneer + mint chutney{pantry_hint}",
            "lunch": "2 multigrain roti + 1 bowl dal/rajma + seasonal sabzi + kachumber salad",
            "snack": "Roasted makhana or chana + buttermilk (chaas) / green tea",
            "dinner": f"100g grilled paneer/soya bhurji stir-fry + sautéed veggies ({meal_notes[0] if meal_notes else 'light carbs'})",
        },
        "grocery_list": {
            "Priority Nutrient Picks": list(dict.fromkeys(nutrient_items))[:8],
            "Daily Proteins": dynamic_protein,
            "Fresh Produce & Staples": [
                "Multigrain atta",
                "Tomatoes, onions, cucumber, lemon",
                "Jeera, haldi, ginger-garlic",
            ],
        },
    }


def _row_to_profile(row: sqlite3.Row) -> Dict[str, Any]:
    plan_raw = row["plan_json"] if _has_col(row, "plan_json") else "{}"
    try:
        plan = json.loads(plan_raw) if plan_raw else {}
    except Exception:
        plan = {}

    checkin_date = row["checkin_date"] if _has_col(row, "checkin_date") else ""
    return {
        "username": row["username"],
        "language": row["language"],
        "goal_type": row["goal_type"],
        "target_delta": row["target_delta"],
        "diet_preference": row["diet_preference"],
        "weight_kg": row["weight_kg"],
        "daily_calorie_target": row["daily_calorie_target"],
        "protein_target_g": row["protein_target_g"],
        "step_target": row["step_target"],
        "workout_days": row["workout_days"],
        "steps_today": row["steps_today"],
        "workout_done_today": row["workout_done_today"],
        "burned_kcal_today": row["burned_kcal_today"] if _has_col(row, "burned_kcal_today") else 0,
        "streak_days": row["streak_days"],
        "xp": row["xp"],
        "checkin_date": checkin_date,
        "priority_nutrients": _safe_json_list(
            row["priority_nutrients_json"] if _has_col(row, "priority_nutrients_json") else None,
            ["High Protein"],
        ),
        "selected_ingredients": _safe_json_list(
            row["selected_ingredients_json"] if _has_col(row, "selected_ingredients_json") else None,
            [],
        ),
        "workout_logs": _safe_json_list(
            row["workout_logs_json"] if _has_col(row, "workout_logs_json") else None,
            [],
        ),
        "notifications": _safe_json_list(
            row["notifications_json"] if _has_col(row, "notifications_json") else None,
            [],
        ),
        "redeemed_rewards": _safe_json_list(
            row["redeemed_rewards_json"] if _has_col(row, "redeemed_rewards_json") else None,
            [],
        ),
        "reward_catalog": REWARD_CATALOG,
        "nutrient_options": list(NUTRIENT_PRESETS.keys()),
        "plan": plan,
    }


def _seed_demo_if_missing(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", ("demo_athlete",)).fetchone()
    if row:
        return
    nutrients = ["High Protein", "Iron & B12 (Veg Focus)"]
    plan = _build_dynamic_plan(
        "Lose Weight & Inches",
        "-3 kg / -1.5 inches in 6 weeks",
        "Veg (No Egg)",
        1700,
        90,
        9000,
        4,
        nutrients,
        ["Paneer (200g)", "Soya chunks", "Palak"],
    )
    notifs = [
        {
            "id": "welcome_goal",
            "title": "Today's Goal Ready",
            "body": "Hit 90g protein, 9,000 steps, and Day 1 Upper Push.",
            "type": "goal",
        }
    ]
    conn.execute(
        """
        INSERT INTO coach_profiles (
            username, pin, language, goal_type, target_delta, diet_preference,
            weight_kg, daily_calorie_target, protein_target_g, step_target, workout_days,
            steps_today, workout_done_today, burned_kcal_today, streak_days, xp,
            checkin_date, plan_json, priority_nutrients_json, selected_ingredients_json,
            notifications_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "demo_athlete",
            _hash_pin("1234"),
            "Hinglish",
            "Lose Weight & Inches",
            "-3 kg / -1.5 inches in 6 weeks",
            "Veg (No Egg)",
            58.0,
            1700,
            90,
            9000,
            4,
            5400,
            0,
            0,
            5,
            380,
            "",
            json.dumps(plan),
            json.dumps(nutrients),
            json.dumps(["Paneer (200g)", "Soya chunks", "Palak"]),
            json.dumps(notifs),
            dt.datetime.utcnow().isoformat(),
        ),
    )
    conn.commit()


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=40)
    pin: str = Field(default="1234", min_length=4, max_length=12)


class PlanRequest(BaseModel):
    username: str
    pin: str = "1234"
    language: str = "Hinglish"
    goal_type: str = "Lose Weight & Inches"
    target_delta: str = "-3 kg / -1.5 inches in 6 weeks"
    diet_preference: str = "Veg (No Egg)"
    weight_kg: float = 58.0
    daily_calorie_target: int = 1700
    protein_target_g: int = 90
    step_target: int = 9000
    workout_days: int = 4
    priority_nutrients: List[str] = Field(default_factory=lambda: ["High Protein"])
    selected_ingredients: List[str] = Field(default_factory=list)


class CheckinRequest(BaseModel):
    username: str
    steps_completed: int = 0
    workout_done: bool = False


class WorkoutLogRequest(BaseModel):
    username: str
    exercise: str
    duration_min: int = 30
    calories_burned: int = 180
    notes: str = ""


class UnplannedMealRequest(BaseModel):
    username: str
    meal_name: str
    calories: int
    protein_g: float = 0.0
    current_consumed_kcal: int = 0


class RedeemRequest(BaseModel):
    username: str
    reward_id: str


class NudgeRequest(BaseModel):
    username: str
    language_code: str = "hi-IN"


class RestoreRequest(BaseModel):
    profile: Dict[str, Any]


@router.post("/login")
def login_coach(req: LoginRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    with _get_conn() as conn:
        _seed_demo_if_missing(conn)
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if row:
            if not _pin_matches(row["pin"], req.pin):
                raise HTTPException(status_code=401, detail="Invalid PIN for this username.")
            return {"status": "ok", "is_new": False, "profile": _row_to_profile(row)}

        plan = _build_dynamic_plan(
            "Lose Weight & Inches",
            "-3 kg / -1.5 inches in 6 weeks",
            "Veg (No Egg)",
            1700,
            90,
            9000,
            4,
            ["High Protein"],
            [],
        )
        notifs = [
            {
                "id": "onboard_tip",
                "title": "Complete Your 3-Step Setup",
                "body": "Pick your priority nutrients & gym split to unlock daily goal alerts.",
                "type": "goal",
            }
        ]
        conn.execute(
            """
            INSERT INTO coach_profiles (
                username, pin, plan_json, notifications_json, updated_at
            ) VALUES (?, ?, ?, ?, ?)
            """,
            (uname, _hash_pin(req.pin), json.dumps(plan), json.dumps(notifs), dt.datetime.utcnow().isoformat()),
        )
        conn.commit()
        created = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        return {"status": "ok", "is_new": True, "profile": _row_to_profile(created)}


@router.post("/plan")
def save_plan(req: PlanRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    plan = _build_dynamic_plan(
        req.goal_type,
        req.target_delta,
        req.diet_preference,
        req.daily_calorie_target,
        req.protein_target_g,
        req.step_target,
        req.workout_days,
        req.priority_nutrients,
        req.selected_ingredients,
    )
    first_focus = plan["workout_split"][0]["focus"] if plan["workout_split"] else "Full Body"
    notifs = [
        {
            "id": f"goal_{_today_str()}",
            "title": "Today's Workout & Meal Goals",
            "body": (
                f"Target {req.daily_calorie_target} kcal · {req.protein_target_g}g protein "
                f"({', '.join(req.priority_nutrients)}) · Today's Split: {first_focus}."
            ),
            "type": "goal",
        }
    ]
    with _get_conn() as conn:
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if not row:
            conn.execute(
                """
                INSERT INTO coach_profiles (
                    username, pin, language, goal_type, target_delta, diet_preference,
                    weight_kg, daily_calorie_target, protein_target_g, step_target, workout_days,
                    plan_json, priority_nutrients_json, selected_ingredients_json,
                    notifications_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    uname,
                    _hash_pin(req.pin),
                    req.language,
                    req.goal_type,
                    req.target_delta,
                    req.diet_preference,
                    req.weight_kg,
                    req.daily_calorie_target,
                    req.protein_target_g,
                    req.step_target,
                    req.workout_days,
                    json.dumps(plan),
                    json.dumps(req.priority_nutrients),
                    json.dumps(req.selected_ingredients),
                    json.dumps(notifs),
                    dt.datetime.utcnow().isoformat(),
                ),
            )
        else:
            conn.execute(
                """
                UPDATE coach_profiles
                SET language = ?, goal_type = ?, target_delta = ?, diet_preference = ?,
                    weight_kg = ?, daily_calorie_target = ?, protein_target_g = ?,
                    step_target = ?, workout_days = ?, plan_json = ?,
                    priority_nutrients_json = ?, selected_ingredients_json = ?,
                    notifications_json = ?, updated_at = ?
                WHERE username = ?
                """,
                (
                    req.language,
                    req.goal_type,
                    req.target_delta,
                    req.diet_preference,
                    req.weight_kg,
                    req.daily_calorie_target,
                    req.protein_target_g,
                    req.step_target,
                    req.workout_days,
                    json.dumps(plan),
                    json.dumps(req.priority_nutrients),
                    json.dumps(req.selected_ingredients),
                    json.dumps(notifs),
                    dt.datetime.utcnow().isoformat(),
                    uname,
                ),
            )
        conn.commit()
        updated = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        return {"status": "ok", "profile": _row_to_profile(updated)}


@router.post("/checkin")
def daily_checkin(req: CheckinRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    with _get_conn() as conn:
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Profile not found.")

        xp_gain = 15
        if req.steps_completed >= row["step_target"]:
            xp_gain += 40
        if req.workout_done:
            xp_gain += 60

        today = _today_str()
        prev_date = row["checkin_date"] if _has_col(row, "checkin_date") else ""
        streak = row["streak_days"]
        if prev_date != today and (req.steps_completed >= row["step_target"] or req.workout_done):
            streak += 1

        new_xp = row["xp"] + xp_gain
        conn.execute(
            """
            UPDATE coach_profiles
            SET steps_today = ?, workout_done_today = ?, streak_days = ?, xp = ?,
                checkin_date = ?, updated_at = ?
            WHERE username = ?
            """,
            (
                req.steps_completed,
                1 if req.workout_done else 0,
                streak,
                new_xp,
                today,
                dt.datetime.utcnow().isoformat(),
                uname,
            ),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        nudge = f"+{xp_gain} XP logged! Streak is now {streak} days ({new_xp} total XP)."
        return {"status": "ok", "nudge": nudge, "profile": _row_to_profile(updated)}


@router.post("/log-workout")
def log_workout(req: WorkoutLogRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    with _get_conn() as conn:
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Profile not found.")

        logs = _safe_json_list(
            row["workout_logs_json"] if _has_col(row, "workout_logs_json") else None,
            [],
        )
        xp_earned = max(40, min(120, req.duration_min * 2))
        entry = {
            "id": len(logs) + 1,
            "date": _today_str(),
            "exercise": req.exercise,
            "duration_min": req.duration_min,
            "calories_burned": req.calories_burned,
            "xp_earned": xp_earned,
            "notes": req.notes,
        }
        logs.insert(0, entry)

        today = _today_str()
        prev_date = row["checkin_date"] if _has_col(row, "checkin_date") else ""
        streak = row["streak_days"] + (1 if prev_date != today else 0)
        new_xp = row["xp"] + xp_earned
        prev_burned = row["burned_kcal_today"] if _has_col(row, "burned_kcal_today") else 0
        new_burned = prev_burned + req.calories_burned

        conn.execute(
            """
            UPDATE coach_profiles
            SET workout_done_today = 1, burned_kcal_today = ?, streak_days = ?, xp = ?,
                checkin_date = ?, workout_logs_json = ?, updated_at = ?
            WHERE username = ?
            """,
            (
                new_burned,
                streak,
                new_xp,
                today,
                json.dumps(logs[:20]),
                dt.datetime.utcnow().isoformat(),
                uname,
            ),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        msg = (
            f"Logged {req.exercise} ({req.duration_min}m, -{req.calories_burned} kcal)! "
            f"+{xp_earned} XP · {streak}-day streak!"
        )
        return {"status": "ok", "nudge": msg, "workout": entry, "profile": _row_to_profile(updated)}


@router.post("/unplanned-meal")
def handle_unplanned_meal(req: UnplannedMealRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    with _get_conn() as conn:
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Profile not found.")

        plan_raw = row["plan_json"] if _has_col(row, "plan_json") else "{}"
        try:
            plan = json.loads(plan_raw) if plan_raw else {}
        except Exception:
            plan = {}
        notifs = _safe_json_list(
            row["notifications_json"] if _has_col(row, "notifications_json") else None,
            [],
        )
        target_kcal = row["daily_calorie_target"]
        burned_today = row["burned_kcal_today"] if _has_col(row, "burned_kcal_today") else 0
        net_after = req.current_consumed_kcal + req.calories - burned_today
        surplus = max(0, net_after - target_kcal)

        burn_mins = max(15, min(40, round(req.calories / 9)))
        recovery_move = (
            f"Unplanned Recovery Finisher: {burn_mins}m Brisk Incline Walk + "
            f"3x30s Mountain Climbers (~{req.calories} kcal)"
        )

        split = plan.get("workout_split", [])
        if split:
            exercises = split[0].get("exercises", [])
            if not any("Unplanned Recovery Finisher" in e for e in exercises):
                exercises.append(recovery_move)
                split[0]["exercises"] = exercises
                plan["workout_split"] = split

        alert = {
            "id": f"unplanned_{len(notifs) + 1}",
            "title": f"Unplanned Meal Logged: {req.meal_name} (+{req.calories} kcal)",
            "body": (
                f"{'Surplus +' + str(surplus) + ' kcal! ' if surplus > 0 else ''}"
                f"Updated Today's Workout with: {recovery_move}."
            ),
            "type": "adjustment",
        }
        notifs.insert(0, alert)

        conn.execute(
            """
            UPDATE coach_profiles
            SET plan_json = ?, notifications_json = ?, updated_at = ?
            WHERE username = ?
            """,
            (json.dumps(plan), json.dumps(notifs[:12]), dt.datetime.utcnow().isoformat(), uname),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        return {
            "status": "ok",
            "adjustment": recovery_move,
            "surplus_kcal": surplus,
            "nudge": alert["body"],
            "profile": _row_to_profile(updated),
        }


@router.post("/redeem")
def redeem_reward(req: RedeemRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    reward = next((r for r in REWARD_CATALOG if r["id"] == req.reward_id), None)
    if not reward:
        raise HTTPException(status_code=404, detail="Reward not found.")

    with _get_conn() as conn:
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Profile not found.")

        redeemed = _safe_json_list(
            row["redeemed_rewards_json"] if _has_col(row, "redeemed_rewards_json") else None,
            [],
        )
        if any(r.get("id") == reward["id"] for r in redeemed if isinstance(r, dict)):
            return {"status": "ok", "nudge": f"Already unlocked: {reward['code']}", "profile": _row_to_profile(row)}

        if row["xp"] < reward["cost_xp"]:
            raise HTTPException(
                status_code=400,
                detail=f"Need {reward['cost_xp']} XP (you have {row['xp']} XP). Log a workout or steps to earn more!",
            )

        new_xp = row["xp"] - reward["cost_xp"]
        redeemed.insert(0, {**reward, "redeemed_at": _today_str()})
        conn.execute(
            """
            UPDATE coach_profiles
            SET xp = ?, redeemed_rewards_json = ?, updated_at = ?
            WHERE username = ?
            """,
            (new_xp, json.dumps(redeemed), dt.datetime.utcnow().isoformat(), uname),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        return {
            "status": "ok",
            "nudge": f"Unlocked {reward['title']}! Voucher code: {reward['code']}",
            "profile": _row_to_profile(updated),
        }


@router.post("/nudge")
def voice_nudge(req: NudgeRequest) -> Dict[str, Any]:
    init_coach_db()
    uname = req.username.strip().lower()
    with _get_conn() as conn:
        _seed_demo_if_missing(conn)
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Profile not found.")

    rem_steps = max(0, row["step_target"] - row["steps_today"])
    nudge_text = (
        f"Namaste {row['username']}! {rem_steps} steps bache hain aur {row['protein_target_g']}g protein target lock hai. "
        f"Aaj ka workout complete karo aur {row['streak_days']}-day streak bachao!"
    )

    audio_b64: Optional[str] = None
    audio_error: Optional[str] = None
    try:
        from sarvam_services import synthesize_coach_voice  # type: ignore

        audio_b64 = synthesize_coach_voice(nudge_text, req.language_code)
    except Exception as exc:
        audio_error = str(exc)

    return {
        "status": "ok",
        "nudge": nudge_text,
        "audio_base64": audio_b64,
        "audio_error": audio_error,
        "profile": _row_to_profile(row),
    }


@router.post("/restore")
def restore_profile(req: RestoreRequest) -> Dict[str, Any]:
    init_coach_db()
    p = req.profile
    uname = str(p.get("username", "demo_athlete")).strip().lower()
    with _get_conn() as conn:
        row = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        plan_json = json.dumps(p.get("plan") or {})
        if not row:
            conn.execute(
                """
                INSERT INTO coach_profiles (
                    username, pin, language, goal_type, target_delta, diet_preference,
                    weight_kg, daily_calorie_target, protein_target_g, step_target, workout_days,
                    steps_today, workout_done_today, streak_days, xp, checkin_date, plan_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    uname,
                    _hash_pin("1234"),
                    p.get("language", "Hinglish"),
                    p.get("goal_type", "Lose Weight & Inches"),
                    p.get("target_delta", "-3 kg / -1.5 inches in 6 weeks"),
                    p.get("diet_preference", "Veg (No Egg)"),
                    float(p.get("weight_kg", 58)),
                    int(p.get("daily_calorie_target", 1700)),
                    int(p.get("protein_target_g", 90)),
                    int(p.get("step_target", 9000)),
                    int(p.get("workout_days", 4)),
                    int(p.get("steps_today", 0)),
                    int(p.get("workout_done_today", 0)),
                    int(p.get("streak_days", 1)),
                    int(p.get("xp", 120)),
                    str(p.get("checkin_date", "")),
                    plan_json,
                    dt.datetime.utcnow().isoformat(),
                ),
            )
            conn.commit()
        updated = conn.execute("SELECT * FROM coach_profiles WHERE username = ?", (uname,)).fetchone()
        return {"status": "ok", "profile": _row_to_profile(updated)}


coach_router = router