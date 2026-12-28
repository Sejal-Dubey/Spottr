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
Here is the copy-pasteable `README.md` content starting from the **Local Setup & Run Instructions** section:

## Local Setup & Run Instructions

### Prerequisites
- Python 3.10+
- Node.js 18+
- A valid [Sarvam AI API Key](https://dashboard.sarvam.ai/)

### 1. Clone the Repository
```bash
git clone [https://github.com/Sejal-Dubey/Spottr.git](https://github.com/Sejal-Dubey/Spottr.git)
cd Spottr

```

### 2. Backend Setup (`FastAPI`)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt

```

Create a `.env` file inside `backend/`:

```env
SARVAM_API_KEY=your_sarvam_api_key_here

```

Start the backend server:

```bash
uvicorn main:app --reload --port 8001

```

### 3. Frontend Setup (`Vite + React`)

Open a second terminal:

```bash
cd frontend
npm install

```

Create a `.env` file inside `frontend/`:

```env
VITE_API_BASE=[http://127.0.0.1:8001](http://127.0.0.1:8001)

```

Start the frontend dev server:

```bash
npm run dev

```

Open `http://localhost:5173` in your browser.

---

## API Endpoints

* `GET /api/dashboard` — Fetch current user stats, streak, XP, meals, and active quests
* `POST /api/log-meal` — Parse voice/text meal via `sarvam-105b`, update macros, generate swap/quest, and optionally synthesize WAV voice reply via `bulbul:v4-flash`
* `POST /api/voice-log` — Transcribe WAV audio via `saaras:v4` and run the full meal + TTS pipeline
* `POST /api/complete-quest` — Mark a burn/step quest complete and award XP

