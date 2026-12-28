# Spottr — Gamified Multilingual Voice Fitness & Nutrition Coach

**Track:** Resolution 02 · Hit the Gym (Sarvam AI Year-End Hackathon 2026)  
**Live Frontend:** https://spottr-kappa.vercel.app/  
**Live Backend API:** https://spottr-api-si2s.onrender.com  
**Demo Video:** _Coming soon (uploading before submission)_

---

## Overview

Most Indian fitness apps fail because logging homemade meals in Hinglish or regional languages is tedious, and generic calorie counters offer no recovery path when you overshoot your daily target.

**Spottr** turns daily fitness consistency into a Duolingo-style gamified loop built for Indian diets and gym routines. Log meals by speaking naturally in Hindi, Hinglish, or English—Spottr parses Indian dishes, tracks macros, dynamically swaps upcoming meals, generates targeted burn quests, and speaks back coaching feedback in your language.

---

## Sarvam AI Stack

Spottr uses three Sarvam AI models end-to-end across its voice-first coaching pipeline:

1. **Saaras (`saaras:v4`) — Multilingual Speech-to-Text**  
   Transcribes spoken regional and Hinglish meal logs and workout check-ins directly from browser microphone audio.
2. **Sarvam 105B (`sarvam-105b`) — Reasoning, Meal Parsing & Adaptive Planning**  
   Extracts Indian food items and macros from unstructured text/speech, recalculates calorie deltas, generates personalized meal swaps, and builds tailored gym workout & grocery plans.
3. **Bulbul (`bulbul:v4-flash`) — Natural Indian Voice Coaching (TTS)**  
   Synthesizes immediate, encouraging spoken feedback and quest prompts in Hindi/Indian English so users can stay hands-free at the gym or kitchen.

---

## Key Features

- **Voice & Text Indian Meal Logging:** Speak or type everyday meals (*"2 roti, masoor dal, aur bhindi"*) for instant macro and calorie estimation.
- **Dynamic Calorie Recovery Loop:** Automatically generates realistic desi meal swaps and targeted burn quests whenever daily intake exceeds targets.
- **Gamified Consistency Engine:** Earn XP, maintain daily gym & nutrition streaks, and complete bite-sized daily quests instead of abandoning rigid plans.
- **Multilingual Voice Replies:** Hands-free audio responses powered by `bulbul:v4-flash`.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS (deployed on Vercel)
- **Backend:** Python, FastAPI, SQLite (deployed on Render)
- **AI Layer:** Sarvam AI (`saaras:v4`, `sarvam-105b`, `bulbul:v4-flash`)

---

## Local Setup & Run Instructions

### Prerequisites
- Python 3.10+
- Node.js 18+
- A valid [Sarvam AI API Key](https://dashboard.sarvam.ai/)

### 1. Clone the Repository
```bash
git clone [https://github.com/Sejal-Dubey/Spottr.git](https://github.com/Sejal-Dubey/Spottr.git)
cd Spottr
