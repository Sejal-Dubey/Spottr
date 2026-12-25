# ⚡ Spottr — Multilingual Voice-First Gym & Calorie Burn Coach

Built for the **Sarvam AI Year-End Hackathon 2026** (Track: **Hit the Gym — Resolution 02**).

## What Spottr Does
- Logs Indian and Hinglish meals naturally across 10 Indian languages (`hi-IN`, `gu-IN`, `mr-IN`, `ta-IN`, `te-IN`, `kn-IN`, `bn-IN`, `pa-IN`, `ml-IN`, `or-IN`).
- Uses **Sarvam 105B** to extract calories and macros (`protein`, `carbs`, `fats`) from everyday Indian meals.
- Dynamically calculates exact gym, walking, and home workout minutes needed to burn off any calorie surplus.

## Sarvam AI Products Used
- **Sarvam 105B** (`sarvam-105b`) — Multilingual meal nutrition extraction & coaching
- **Saaras** *(Day 2)* — Voice meal & gym set logging
- **Bulbul v4 Flash** *(Day 2)* — Spoken workout & calorie feedback

## Quick Setup
```bash
cd backend
pip install -r requirements.txt
export SARVAM_API_KEY="your_indus_api_key"
uvicorn main:app --reload