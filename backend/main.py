import os
import json
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from dotenv import load_dotenv
from sarvamai import SarvamAI

load_dotenv()

app = FastAPI(title="Spottr API — Multilingual Voice Fitness & Calorie Burn Coach")

SUPPORTED_LANGUAGES = [
    "hi-IN", "gu-IN", "mr-IN", "ta-IN", "te-IN",
    "kn-IN", "bn-IN", "pa-IN", "ml-IN", "or-IN"
]

class MealRequest(BaseModel):
    meal_text: str
    language: str = "hi-IN"
    weight_kg: float = 60.0
    daily_target_kcal: int = 1800
    already_consumed_kcal: int = 0

def calculate_burn_plan(surplus_kcal: int, weight_kg: float):
    if surplus_kcal <= 0:
        return []
    exercises = [
        {"name": "Incline Treadmill Walk (12% @ 5 km/h)", "met": 6.0},
        {"name": "Brisk Outdoor Walk (10k-step pace)", "met": 4.3},
        {"name": "Home Planks & Bodyweight Circuit", "met": 7.0},
    ]
    plan = []
    for ex in exercises:
        kcal_per_min = (ex["met"] * 3.5 * weight_kg) / 200
        mins = max(5, round(surplus_kcal / kcal_per_min))
        plan.append({
            "exercise": ex["name"],
            "minutes": mins,
            "estimated_burn_kcal": round(mins * kcal_per_min)
        })
    return plan

@app.get("/")
def health():
    return {
        "app": "Spottr",
        "status": "Day 1 Live",
        "supported_indian_languages": SUPPORTED_LANGUAGES
    }

@app.post("/api/log-meal")
def log_meal(req: MealRequest):
    api_key = os.getenv("SARVAM_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="SARVAM_API_KEY not configured")

    client = SarvamAI(api_subscription_key=api_key)

    prompt = (
        f"Extract nutrition for this Indian/Hinglish meal: '{req.meal_text}'. "
        "Reply ONLY with valid JSON: "
        '{"item": string, "calories": int, "protein_g": float, "carbs_g": float, "fats_g": float, "coach_tip": string}'
    )

    response = client.chat.completions(
        model="sarvam-105b",
        messages=[
            {"role": "system", "content": "You are Spottr, a concise Indian fitness & nutrition coach. Output raw JSON only."},
            {"role": "user", "content": prompt}
        ],
        max_tokens=200,
        temperature=0.2
    )

    raw = response.choices[0].message.content.strip()
    raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    parsed = json.loads(raw)

    total_consumed = req.already_consumed_kcal + int(parsed["calories"])
    surplus = max(0, total_consumed - req.daily_target_kcal)

    return {
        "meal": parsed,
        "total_consumed_kcal": total_consumed,
        "surplus_kcal": surplus,
        "burn_options": calculate_burn_plan(surplus, req.weight_kg)
    }