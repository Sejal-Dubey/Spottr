import { useCallback, useEffect, useRef, useState } from "react";
import "./styles/spottr-ui.css";
import { CoachHub, type CoachProfile, type CoachStage, type ToastTone } from "./components/CoachHub";

const RAW_API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8001";
const API_BASE = RAW_API_BASE.replace(/\/+$/, "");

type ActiveTab = "gym" | "meals";
type MealsSubTab = "log" | "swaps" | "groceries";
type ToastItem = {
  id: string;
  message: string;
  tone: ToastTone;
};
type Language = { code: string; label: string };
type BurnQuest = {
  id: string;
  exercise: string;
  minutes: number;
  estimated_burn_kcal: number;
  xp_reward: number;
  badge: string;
  is_recovery: boolean;
};
type Swap = { meal: string; kcal: number; protein_g: number; tag: string };
type MealLog = {
  id: number;
  item: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
  fiber_g?: number;
  iron_mg?: number;
  calcium_mg?: number;
  b12_mcg?: number;
  source: string;
  coach_tip: string;
};
type WorkoutLogItem = {
  id: string;
  name: string;
  minutes: number;
  kcal: number;
  xp: number;
  timeLabel: string;
};
type PlateMeta = {
  item: string;
  calories: number;
  protein_g: number;
  fiber_g: number;
  iron_mg: number;
  calcium_mg: number;
  b12_mcg: number;
};
type CrossTabNudge = {
  targetTab: ActiveTab;
  ctaLabel: string;
  deltaLabel: string;
  message: string;
};
type DashboardState = {
  profile: {
    weight_kg: number;
    daily_target_kcal: number;
    dietary_pref: string;
    preferred_lang: string;
    xp: number;
    streak_days: number;
    level: number;
    next_level_xp: number;
    shield_hp: number;
    badges: string[];
  };
  summary: {
    consumed_kcal: number;
    burned_kcal: number;
    net_kcal: number;
    daily_target_kcal: number;
    remaining_kcal: number;
    surplus_kcal: number;
    protein_g: number;
    carbs_g: number;
    fats_g: number;
  };
  burn_quests: BurnQuest[];
  smart_swaps: Swap[];
  meals: MealLog[];
  supported_languages: Language[];
};

const QUICK_MEALS = [
  "2 roti + masoor dal",
  "100g paneer tikka + salad",
  "suji chilla + curd",
  "poha + peanuts",
];

const WORKOUT_SPLITS = [
  {
    day: "Day 1",
    title: "Upper Push + Core",
    focus: "Incline Push-ups 3x12 - Shoulder Press 3x10 - Tricep Dips 3x12 - Plank 3x45s",
  },
  {
    day: "Day 2",
    title: "Lower Body + Glutes",
    focus: "Goblet Squats 4x12 - RDL 3x12 - Reverse Lunges 3x10/leg - Calf Raises 3x15",
  },
  {
    day: "Day 3",
    title: "Upper Pull + Posture",
    focus: "Lat Pulldown / Rows 4x12 - Single-Arm Row 3x10 - Face Pulls 3x15 - Dead Bug 3x12",
  },
  {
    day: "Day 4",
    title: "Metabolic Finisher",
    focus: "Kettlebell Swings 4x15 - Step-Ups 3x12/leg - Mountain Climbers 3x30s - 20m Walk",
  },
];

const GROCERY_ITEMS = [
  "Paneer (250g)",
  "Masoor / Moong Dal",
  "Rolled Oats & Suji",
  "Curd / Greek Yogurt",
  "Spinach & Bhindi",
  "Mixed Seeds & Walnuts",
];

function SpottrLogo() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#10B981" />
      <path d="M7 14H21M9 10.5V17.5M19 10.5V17.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="21.5" cy="7.5" r="2.2" fill="#FDE68A" />
    </svg>
  );
}

function SunMoonIcon({ dark }: { dark: boolean }) {
  return dark ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function downsampleTo16k(samples: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return samples;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count++;
    }
    result[i] = count > 0 ? sum / count : 0;
  }
  return result;
}

function encodeWav16kMono(samples: Float32Array, sampleRate = 16000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}

async function readErrorDetail(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const json = JSON.parse(text);
    return json.detail || json.error?.message || text || `HTTP ${res.status}`;
  } catch {
    return text || `HTTP ${res.status}`;
  }
}

function parseWorkoutText(text: string): { name: string; minutes: number; kcal: number } {
  const trimmed = text.trim();
  const minMatch = trimmed.match(/(\d+)\s*(?:m|min|mins|minutes)/i);
  const kcalMatch = trimmed.match(/(\d+)\s*(?:kcal|cal)/i);
  const minutes = minMatch ? Math.max(5, Number(minMatch[1])) : 30;
  const kcal = kcalMatch ? Math.max(30, Number(kcalMatch[1])) : Math.round(minutes * 6.2);
  const cleanName = trimmed.replace(/\b\d+\s*(?:m|min|mins|minutes|kcal|cal)\b/gi, "").trim();
  return {
    name: cleanName || "Strength + Finisher",
    minutes,
    kcal,
  };
}

export default function App() {
  const [stage, setStage] = useState<CoachStage>("landing");
  const [activeTab, setActiveTab] = useState<ActiveTab>("gym");
  const [mealsSubTab, setMealsSubTab] = useState<MealsSubTab>("log");
  const [activeProfile, setActiveProfile] = useState<CoachProfile | null>(null);
  const [menuOpen, setMenuOpen] = useState<"settings" | "profile" | "alerts" | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [state, setState] = useState<DashboardState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mealText, setMealText] = useState("");
  const [workoutText, setWorkoutText] = useState("");
  const [workoutMinutes, setWorkoutMinutes] = useState("35");
  const [workoutKcal, setWorkoutKcal] = useState("220");
  const [stepsInput, setStepsInput] = useState("6400");
  const [gymCheckedIn, setGymCheckedIn] = useState(false);
  const [workoutLogs, setWorkoutLogs] = useState<WorkoutLogItem[]>([
    { id: "seed-1", name: "Upper Body Push + Core", minutes: 35, kcal: 220, xp: 70, timeLabel: "Today" },
  ]);

  const [lang, setLang] = useState("hi-IN");
  const [coachMsg, setCoachMsg] = useState("Ready to log your next meal or workout.");
  const [lastAudio, setLastAudio] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [lastPlateMeta, setLastPlateMeta] = useState<PlateMeta | null>(null);
  const [crossTabNudge, setCrossTabNudge] = useState<CrossTabNudge | null>(null);
  const [scoreDeltaToast, setScoreDeltaToast] = useState<string | null>(null);
  const [checkedGroceries, setCheckedGroceries] = useState<Record<string, boolean>>({});

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [expandedMealIds, setExpandedMealIds] = useState<Record<number, boolean>>({});

  const mealInputRef = useRef<HTMLInputElement | null>(null);
  const workoutInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = "success") => {
      const clean = message.trim();
      if (!clean) return;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message: clean, tone }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 3600);
    },
    [dismissToast]
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const flashScoreDelta = (label: string) => {
    setScoreDeltaToast(label);
    window.setTimeout(() => {
      setScoreDeltaToast((prev) => (prev === label ? null : prev));
    }, 3200);
  };

  const playAudio = (b64?: string | null) => {
    if (!b64) return;
    setLastAudio(b64);
    const audio = new Audio(`data:audio/wav;base64,${b64}`);
    audio.play().catch(() => {});
  };

  const loadDashboard = useCallback(
    async (notify = false) => {
      setErrorMsg(null);
      const res = await fetch(`${API_BASE}/api/dashboard`);
      if (!res.ok) throw new Error(await readErrorDetail(res));
      const data: DashboardState = await res.json();
      setState(data);
      setLang(data.profile.preferred_lang || "hi-IN");
      if (notify) pushToast("Dashboard synced with backend.", "success");
    },
    [pushToast]
  );

  useEffect(() => {
    loadDashboard().catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : "Could not reach backend.";
      setErrorMsg(msg);
      setCoachMsg(msg);
      pushToast(msg, "error");
    });
  }, [loadDashboard, pushToast]);

  const applyResponse = (
    data: {
      coach_message?: string;
      audio_base64?: string | null;
      state?: DashboardState;
      transcript?: string;
      logged_meal?: { item?: string; calories?: number; protein_g?: number };
    },
    source: "meal" | "workout"
  ) => {
    setErrorMsg(null);
    const prevXp = state?.profile.xp ?? 0;
    const prefix = data.transcript ? `Heard "${data.transcript}" — ` : "";
    const fullMessage = data.coach_message
      ? prefix + data.coach_message
      : source === "meal"
        ? "Meal logged and macros updated."
        : "Workout logged and XP synced.";

    setCoachMsg(fullMessage);
    pushToast(fullMessage, "success");

    if (data.state) {
      setState(data.state);
      const gained = Math.max(15, data.state.profile.xp - prevXp);
      flashScoreDelta(`+${gained} XP`);
    }
    playAudio(data.audio_base64);

    if (source === "meal") {
      const itemName = data.logged_meal?.item || data.state?.meals?.[0]?.item || "Logged Meal";
      const proteinVal = data.logged_meal?.protein_g ?? data.state?.meals?.[0]?.protein_g ?? 12;
      setCrossTabNudge({
        targetTab: "gym",
        ctaLabel: "Open Gym Goals",
        deltaLabel: `+${proteinVal}g P`,
        message: `${itemName} logged. Gym tab updated your evening finisher & recovery readiness.`,
      });
    } else {
      setCrossTabNudge({
        targetTab: "meals",
        ctaLabel: "Open Meals Buffer",
        deltaLabel: "Buffer +",
        message: "Workout synced. Meals tab unlocked an extra recovery buffer for today.",
      });
    }
  };

  const handleLogMeal = async (e: React.FormEvent, overrideText?: string) => {
    e.preventDefault();
    const textToLog = (overrideText ?? mealText).trim();
    if (!textToLog) {
      pushToast("Enter a meal first before logging.", "info");
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/log-meal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meal_text: textToLog, language: lang, speak_reply: true }),
      });
      if (!res.ok) throw new Error(await readErrorDetail(res));
      const payload = await res.json();
      applyResponse(payload, "meal");
      setMealText("");
      setActiveTab("meals");
      setMealsSubTab("log");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Meal log failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  const submitWorkout = async (params: { exercise: string; minutes: number; kcal: number; xp: number }) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/complete-quest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          exercise: params.exercise,
          minutes: params.minutes,
          burned_kcal: params.kcal,
          xp_reward: params.xp,
        }),
      });
      if (!res.ok) throw new Error(await readErrorDetail(res));
      const payload = await res.json();
      setWorkoutLogs((prev) => [
        {
          id: `${Date.now()}`,
          name: params.exercise,
          minutes: params.minutes,
          kcal: params.kcal,
          xp: params.xp,
          timeLabel: "Just now",
        },
        ...prev.slice(0, 5),
      ]);
      applyResponse(payload, "workout");
      setWorkoutText("");
      setActiveTab("gym");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Workout log failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleLogWorkoutForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseWorkoutText(workoutText);
    const mins = Number(workoutMinutes) > 0 ? Number(workoutMinutes) : parsed.minutes;
    const kcal = Number(workoutKcal) > 0 ? Number(workoutKcal) : parsed.kcal;
    const xp = Math.max(40, Math.round(kcal / 3));
    await submitWorkout({ exercise: parsed.name, minutes: mins, kcal, xp });
  };

  const handleCompleteQuest = async (q: BurnQuest) => {
    await submitWorkout({
      exercise: q.exercise,
      minutes: q.minutes,
      kcal: q.estimated_burn_kcal,
      xp: q.xp_reward,
    });
  };

  const handleGymCheckIn = async () => {
    setGymCheckedIn(true);
    await submitWorkout({
      exercise: `Gym Check-In (${Number(stepsInput) || 6400} steps)`,
      minutes: 20,
      kcal: 110,
      xp: 45,
    });
  };

  const cleanupAudio = () => {
    processorRef.current?.disconnect();
    sourceRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close().catch(() => {});
    processorRef.current = null;
    sourceRef.current = null;
    streamRef.current = null;
    audioCtxRef.current = null;
  };

  const toggleVoice = async () => {
    if (recording) {
      setRecording(false);
      const chunks = pcmChunksRef.current;
      const sr = sampleRateRef.current;
      cleanupAudio();

      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      if (totalLen < 1600) {
        const msg = "Recording too short. Speak for at least 1 second.";
        setErrorMsg(msg);
        pushToast(msg, "error");
        return;
      }

      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      const wavBlob = encodeWav16kMono(downsampleTo16k(merged, sr), 16000);
      const fd = new FormData();
      fd.append("audio", wavBlob, "meal.wav");
      fd.append("language", lang);

      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`${API_BASE}/api/voice-log`, { method: "POST", body: fd });
        if (!res.ok) throw new Error(await readErrorDetail(res));
        const payload = await res.json();
        applyResponse(payload, activeTab === "gym" ? "workout" : "meal");
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Voice log failed.";
        setErrorMsg(msg);
        setCoachMsg(msg);
        pushToast(msg, "error");
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioContextCtor();
      sampleRateRef.current = ctx.sampleRate;
      pcmChunksRef.current = [];

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (ev) => {
        pcmChunksRef.current.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      sourceRef.current = source;
      processorRef.current = processor;
      setErrorMsg(null);
      setRecording(true);
      pushToast("Listening... tap Stop Voice when done.", "info");
    } catch (err: unknown) {
      cleanupAudio();
      const msg = err instanceof Error ? err.message : "Microphone permission denied.";
      setErrorMsg(msg);
      setCoachMsg(msg);
      pushToast(msg, "error");
    }
  };

  const handleScanImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("image", file);
    fd.append("language", lang);
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/scan-meal`, { method: "POST", body: fd });
      if (!res.ok) throw new Error(await readErrorDetail(res));
      const payload = await res.json();
      applyResponse(payload, "meal");
      setActiveTab("meals");
      setMealsSubTab("log");
      const topMeal = payload?.state?.meals?.[0];
      setLastPlateMeta({
        item: topMeal?.item || payload?.meal_name || file.name.replace(/\.[^.]+$/, "") || "Scanned Plate",
        calories: Number(topMeal?.calories ?? payload?.calories ?? 420),
        protein_g: Number(topMeal?.protein_g ?? payload?.protein_g ?? 21),
        fiber_g: Number(topMeal?.fiber_g ?? payload?.fiber_g ?? 5.5),
        iron_mg: Number(topMeal?.iron_mg ?? payload?.iron_mg ?? 3.0),
        calcium_mg: Number(topMeal?.calcium_mg ?? payload?.calcium_mg ?? 175),
        b12_mcg: Number(topMeal?.b12_mcg ?? payload?.b12_mcg ?? 0.5),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Plate scan failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  };

  const flagPlateAsUnplanned = async (meta: PlateMeta) => {
    if (!activeProfile) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/coach/unplanned-meal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: activeProfile.username,
          meal_name: meta.item,
          calories: meta.calories,
          protein_g: meta.protein_g,
          current_consumed_kcal: state?.summary.consumed_kcal ?? 0,
        }),
      });
      if (!res.ok) throw new Error(await readErrorDetail(res));
      const data = await res.json();
      if (data.profile) setActiveProfile(data.profile);
      await loadDashboard().catch(() => {});
      const msg = data.nudge || `Updated today's workout after ${meta.item}.`;
      setCoachMsg(msg);
      pushToast(msg, "success");
      setCrossTabNudge({
        targetTab: "gym",
        ctaLabel: "Open Gym Adjustment",
        deltaLabel: "Synced",
        message: `Flagged ${meta.item}. Gym tab now reflects your updated burn target.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Adjustment failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  const toggleMealDetails = (id: number) => {
    setExpandedMealIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const initials = (activeProfile?.username || "SP").slice(0, 2).toUpperCase();
  const notifications = activeProfile?.notifications || [];

  const renderToastStack = () => (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast-card is-${t.tone}`} role="status">
          <span>{t.message}</span>
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss notification"
            onClick={() => dismissToast(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );

  const renderTopbar = (subtitle: string) => (
    <header className="spottr-topbar surface-card" onClick={(e) => e.stopPropagation()}>
      <button className="brand-lockup" type="button" data-tooltip="Spottr Home" onClick={() => setStage("landing")}>
        <SpottrLogo />
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="brand-title">Spottr</span>
            <span className="brand-pill">2-Tab Loop</span>
            {scoreDeltaToast && <span className="delta-pill">{scoreDeltaToast}</span>}
          </div>
          <p className="kpi-sub" style={{ marginTop: 0 }}>{subtitle}</p>
        </div>
      </button>

      <div className="topbar-actions">
        <div className="primary-mode-tabs" role="tablist" aria-label="Spottr Sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "gym"}
            className={`mode-tab ${activeTab === "gym" ? "is-active" : ""}`}
            onClick={() => {
              setStage("hub");
              setActiveTab("gym");
            }}
          >
            Gym
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "meals"}
            className={`mode-tab ${activeTab === "meals" ? "is-active" : ""}`}
            onClick={() => {
              setStage("hub");
              setActiveTab("meals");
            }}
          >
            Meals
          </button>
        </div>

        <button
          className="icon-btn"
          type="button"
          data-tooltip="How to Use Spottr"
          title="How to Use Spottr"
          onClick={() => {
            setMenuOpen(null);
            setStage("guide");
          }}
        >
          ?
        </button>

        <button
          className="icon-btn"
          type="button"
          data-tooltip={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          onClick={() => {
            const next = theme === "light" ? "dark" : "light";
            setTheme(next);
            pushToast(`Switched to ${next} mode.`, "info");
          }}
        >
          <SunMoonIcon dark={theme === "dark"} />
        </button>

        <div className="menu-wrap notif-wrap">
          <button
            className="icon-btn"
            type="button"
            data-tooltip="Today's goals & alerts"
            title="Today's goals & alerts"
            onClick={() => setMenuOpen((m) => (m === "alerts" ? null : "alerts"))}
          >
            <BellIcon />
            {notifications.length > 0 && <span className="notif-dot" />}
          </button>
          {menuOpen === "alerts" && (
            <div className="menu-dropdown notif-popover">
              <div className="menu-header">
                <strong>Today&apos;s Goals &amp; Alerts</strong>
              </div>
              {notifications.length === 0 ? (
                <div className="kpi-sub" style={{ padding: "8px 10px" }}>
                  Finish onboarding in the Wizard to get daily goal and surplus alerts.
                </div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="notif-item">
                    <strong>{n.title}</strong>
                    <div className="kpi-sub">{n.body}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="menu-wrap">
          <button
            className="icon-btn"
            type="button"
            data-tooltip="Settings"
            title="Settings"
            onClick={() => setMenuOpen((m) => (m === "settings" ? null : "settings"))}
          >
            <GearIcon />
          </button>
          {menuOpen === "settings" && (
            <div className="menu-dropdown">
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("hub"); }}>
                Coach Hub
              </button>
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("guide"); }}>
                How to Use
              </button>
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("wizard"); }}>
                Edit Goals (Wizard)
              </button>
              {lastAudio && (
                <button
                  className="menu-item"
                  type="button"
                  onClick={() => {
                    setMenuOpen(null);
                    playAudio(lastAudio);
                    pushToast("Replaying coach audio.", "info");
                  }}
                >
                  Replay Voice
                </button>
              )}
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("landing"); }}>
                Landing Page
              </button>
            </div>
          )}
        </div>

        <div className="menu-wrap">
          <button
            className="avatar-btn"
            type="button"
            data-tooltip={activeProfile ? `@${activeProfile.username}` : "Account & Profile"}
            title="Account & Profile"
            onClick={() => setMenuOpen((m) => (m === "profile" ? null : "profile"))}
          >
            {initials}
          </button>
          {menuOpen === "profile" && (
            <div className="menu-dropdown">
              <div className="menu-header">
                <strong>@{activeProfile?.username || "Guest"}</strong>
                <div className="kpi-sub">
                  {activeProfile ? `${activeProfile.streak_days}d streak · ${activeProfile.xp} XP` : "Not signed in"}
                </div>
              </div>
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("profile"); }}>
                Account Details
              </button>
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("auth"); }}>
                Switch Account / PIN
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );

  if (!state) {
    return (
      <div className="spottr-page" onClick={() => setMenuOpen(null)}>
        {renderTopbar(coachMsg)}
        <CoachHub
          stage={stage}
          activeHubTab={activeTab}
          onStageChange={setStage}
          onProfileChange={setActiveProfile}
          languageCode={lang}
          mealsCount={0}
          proteinLoggedG={0}
          consumedKcalToday={0}
          onStatusMessage={(m) => setCoachMsg(m)}
          onPlayAudio={(b64) => playAudio(b64)}
          onToast={pushToast}
        />
        {stage === "hub" && (
          <div className="surface-card panel">
            <h2 className="panel-title">{errorMsg ? "Spottr Backend Error" : "Loading Spottr..."}</h2>
            <p className="kpi-sub">Target: <code>{API_BASE}</code></p>
            {errorMsg && (
              <div className="alert-box" role="alert" style={{ marginTop: 10 }}>
                <span className="alert-icon">!</span>
                <span>{errorMsg}</span>
              </div>
            )}
            <button
              className="btn btn-brand"
              style={{ marginTop: 14 }}
              onClick={() =>
                loadDashboard(true).catch((e) => {
                  const msg = String(e);
                  setErrorMsg(msg);
                  pushToast(msg, "error");
                })
              }
            >
              Retry Connection
            </button>
          </div>
        )}
        {renderToastStack()}
      </div>
    );
  }

  const { profile, summary, burn_quests, smart_swaps, meals, supported_languages } = state;
  const kcalPct = Math.min(100, Math.round((summary.consumed_kcal / Math.max(1, summary.daily_target_kcal)) * 100));
  const proteinTargetG = 95;
  const proteinPct = Math.min(100, Math.round((summary.protein_g / proteinTargetG) * 100));
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, profile.next_level_xp)) * 100));

  const recoveryBufferKcal = Math.round(summary.burned_kcal * 0.5);
  const adjustedTargetKcal = summary.daily_target_kcal + recoveryBufferKcal;
  const comboCount = (meals.length > 0 ? 1 : 0) + (summary.burned_kcal > 0 ? 1 : 0);
  const comboMultiplier = comboCount === 2 ? "1.2x" : "1.0x";
  const unifiedScore = profile.xp + summary.burned_kcal + Math.round(summary.protein_g * 2);

  const gymGoalNote =
    summary.protein_g < 40
      ? "Moderate volume — pair evening set with +20g protein."
      : "Fuelled — ready for progressive overload or finisher.";

  return (
    <div className="spottr-page has-mobile-bar" onClick={() => setMenuOpen(null)}>
      {renderTopbar(coachMsg)}

      <CoachHub
        stage={stage}
        activeHubTab={activeTab}
        onStageChange={setStage}
        onProfileChange={setActiveProfile}
        languageCode={lang}
        mealsCount={meals.length}
        proteinLoggedG={summary.protein_g}
        consumedKcalToday={summary.consumed_kcal}
        onStatusMessage={(m) => setCoachMsg(m)}
        onPlayAudio={(b64) => playAudio(b64)}
        onToast={pushToast}
      />

      {stage === "hub" && (
        <>
          {crossTabNudge && crossTabNudge.targetTab !== activeTab && (
            <div className="nudge-banner surface-card" role="status">
              <div className="nudge-copy">
                <span className="delta-pill">{crossTabNudge.deltaLabel}</span>
                <span>{crossTabNudge.message}</span>
              </div>
              <button
                type="button"
                className="btn btn-brand"
                onClick={() => {
                  setActiveTab(crossTabNudge.targetTab);
                  setCrossTabNudge(null);
                }}
              >
                {crossTabNudge.ctaLabel}
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="alert-box" role="alert" style={{ marginBottom: 12 }}>
              <span className="alert-icon">!</span>
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="spottr-shell">
            <main className="spottr-main">
              {activeTab === "gym" ? (
                <div className="bento-stack">
                  <section className="surface-card panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">Gym Logger (Text + Voice)</h2>
                        <p className="kpi-sub">Type anything freely or tap Voice Log — updates Score, Shield HP, and Meals buffer.</p>
                      </div>
                      <span className="badge-pill">Adjusted Target: {adjustedTargetKcal} kcal</span>
                    </div>

                    <form onSubmit={handleLogWorkoutForm} className="dual-log-form">
                      <input
                        ref={workoutInputRef}
                        className="input"
                        value={workoutText}
                        onChange={(e) => setWorkoutText(e.target.value)}
                        placeholder="Write any workout..."
                      />
                      <input
                        className="input num-input"
                        type="number"
                        min={5}
                        max={240}
                        value={workoutMinutes}
                        onChange={(e) => setWorkoutMinutes(e.target.value)}
                        aria-label="Minutes"
                        placeholder="Min"
                      />
                      <input
                        className="input num-input"
                        type="number"
                        min={20}
                        max={1500}
                        value={workoutKcal}
                        onChange={(e) => setWorkoutKcal(e.target.value)}
                        aria-label="Calories burned"
                        placeholder="kcal"
                      />
                      <button className="btn btn-brand" type="submit" disabled={loading}>
                        Log Workout
                      </button>
                      <button
                        className={`btn btn-voice ${recording ? "is-recording" : ""}`}
                        type="button"
                        disabled={loading}
                        onClick={toggleVoice}
                      >
                        {recording ? "Stop Voice" : "Voice Log"}
                      </button>
                    </form>

                    <div className="checkin-row">
                      <input
                        className="input num-input"
                        type="number"
                        min={0}
                        max={50000}
                        value={stepsInput}
                        onChange={(e) => setStepsInput(e.target.value)}
                        aria-label="Steps today"
                      />
                      <button className="btn" type="button" disabled={loading} onClick={handleGymCheckIn}>
                        {gymCheckedIn ? "Gym Checked In ✓" : "Check In Gym"}
                      </button>
                      <span className="kpi-sub">{gymGoalNote}</span>
                    </div>
                  </section>

                  <section className="surface-card panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">Burn Quests &amp; Finishers</h2>
                        <p className="kpi-sub">One-tap quests sync burn and XP directly to your unified score.</p>
                      </div>
                      <span className="badge-pill">{burn_quests.length} active</span>
                    </div>
                    <div className="quest-grid">
                      {burn_quests.map((q) => (
                        <div key={q.id} className="subcard quest-card">
                          <div>
                            <span className="badge-pill">{q.is_recovery ? "Recovery" : q.badge}</span>
                            <strong style={{ display: "block", marginTop: 6 }}>{q.exercise}</strong>
                            <div className="kpi-sub">
                              {q.minutes}m · ~{q.estimated_burn_kcal} kcal · +{q.xp_reward} XP
                            </div>
                          </div>
                          <button
                            className="btn btn-brand"
                            type="button"
                            disabled={loading}
                            onClick={() => handleCompleteQuest(q)}
                          >
                            Complete
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="surface-card panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">4-Day Split &amp; Recent Sessions</h2>
                        <p className="kpi-sub">Your weekly structure alongside today&apos;s logged sets.</p>
                      </div>
                    </div>
                    <div className="workout-split-grid">
                      {WORKOUT_SPLITS.map((split) => (
                        <div key={split.day} className="subcard">
                          <span className="badge-pill">{split.day}</span>
                          <strong style={{ display: "block", marginTop: 6 }}>{split.title}</strong>
                          <p className="kpi-sub">{split.focus}</p>
                        </div>
                      ))}
                    </div>
                    <div className="log-list" style={{ marginTop: 12 }}>
                      {workoutLogs.map((item) => (
                        <div key={item.id} className="log-row">
                          <div>
                            <strong>{item.name}</strong>
                            <div className="kpi-sub">{item.timeLabel} · {item.minutes}m</div>
                          </div>
                          <div className="log-meta">
                            <span>{item.kcal} kcal</span>
                            <span className="delta-pill">+{item.xp} XP</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              ) : (
                <div className="bento-stack">
                  <section className="surface-card panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">Meals Logger (Text, Voice &amp; Photo)</h2>
                        <p className="kpi-sub">Write anything freely, use Voice Log (indigo/amber), or scan a plate.</p>
                      </div>
                      <select
                        className="input lang-select"
                        value={lang}
                        onChange={(e) => {
                          setLang(e.target.value);
                          pushToast(`Language set to ${e.target.value}.`, "info");
                        }}
                        aria-label="Language"
                      >
                        {supported_languages.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="subtabs">
                      {(["log", "swaps", "groceries"] as const).map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          className={`btn ${mealsSubTab === sub ? "btn-brand" : ""}`}
                          onClick={() => setMealsSubTab(sub)}
                        >
                          {sub === "log" ? "Meal Log" : sub === "swaps" ? "Smart Swaps" : "Groceries"}
                        </button>
                      ))}
                    </div>

                    {mealsSubTab === "log" && (
                      <>
                        <form onSubmit={(e) => handleLogMeal(e)} className="dual-log-form">
                          <input
                            ref={mealInputRef}
                            className="input"
                            value={mealText}
                            onChange={(e) => setMealText(e.target.value)}
                            placeholder="Write any meal..."
                          />
                          <button className="btn btn-brand" type="submit" disabled={loading}>
                            Log Meal
                          </button>
                          <button
                            className={`btn btn-voice ${recording ? "is-recording" : ""}`}
                            type="button"
                            disabled={loading}
                            onClick={toggleVoice}
                          >
                            {recording ? "Stop Voice" : "Voice Log"}
                          </button>
                          <label className="btn" style={{ cursor: "pointer" }}>
                            Scan Plate
                            <input type="file" accept="image/*" hidden disabled={loading} onChange={handleScanImage} />
                          </label>
                        </form>

                        <div className="chip-row" style={{ marginTop: 10 }}>
                          {QUICK_MEALS.map((qm) => (
                            <button
                              key={qm}
                              type="button"
                              className="chip-btn"
                              disabled={loading}
                              onClick={(e) => handleLogMeal(e, qm)}
                            >
                              {qm}
                            </button>
                          ))}
                        </div>

                        {lastPlateMeta && (
                          <div className="subcard" style={{ marginTop: 12 }}>
                            <div className="panel-head">
                              <div>
                                <strong>Scanned: {lastPlateMeta.item}</strong>
                                <div className="kpi-sub">
                                  {lastPlateMeta.calories} kcal · {lastPlateMeta.protein_g}g P · {lastPlateMeta.fiber_g}g fiber
                                </div>
                              </div>
                              {activeProfile && (
                                <button
                                  type="button"
                                  className="btn"
                                  disabled={loading}
                                  onClick={() => flagPlateAsUnplanned(lastPlateMeta)}
                                >
                                  Flag Unplanned → Gym
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="log-list" style={{ marginTop: 12 }}>
                          {meals.map((m) => {
                            const expanded = Boolean(expandedMealIds[m.id]);
                            return (
                              <div key={m.id} className="log-row">
                                <div style={{ flex: 1 }}>
                                  <button
                                    type="button"
                                    className="link-btn"
                                    onClick={() => toggleMealDetails(m.id)}
                                  >
                                    <strong>{m.item}</strong>
                                  </button>
                                  <div className="kpi-sub">{m.source} · {m.coach_tip}</div>
                                  {expanded && (
                                    <div className="kpi-sub" style={{ marginTop: 4 }}>
                                      C: {m.carbs_g}g · F: {m.fats_g}g · Iron: {m.iron_mg ?? 0}mg · Ca: {m.calcium_mg ?? 0}mg · B12: {m.b12_mcg ?? 0}mcg
                                    </div>
                                  )}
                                </div>
                                <div className="log-meta">
                                  <span>{m.calories} kcal</span>
                                  <span className="delta-pill">{m.protein_g}g P</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {mealsSubTab === "swaps" && (
                      <div className="quest-grid">
                        {smart_swaps.map((s) => (
                          <div key={s.meal} className="subcard quest-card">
                            <div>
                              <span className="badge-pill">{s.tag}</span>
                              <strong style={{ display: "block", marginTop: 6 }}>{s.meal}</strong>
                              <div className="kpi-sub">{s.kcal} kcal · {s.protein_g}g protein</div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-brand"
                              disabled={loading}
                              onClick={(e) => handleLogMeal(e, s.meal)}
                            >
                              Log Swap
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {mealsSubTab === "groceries" && (
                      <div className="log-list">
                        {GROCERY_ITEMS.map((item) => {
                          const checked = Boolean(checkedGroceries[item]);
                          return (
                            <label key={item} className="log-row" style={{ cursor: "pointer" }}>
                              <span style={{ textDecoration: checked ? "line-through" : "none" }}>{item}</span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const nextState = !checked;
                                  setCheckedGroceries((prev) => ({ ...prev, [item]: nextState }));
                                  pushToast(`${nextState ? "Checked" : "Unchecked"}: ${item}`, "info");
                                }}
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>
              )}
            </main>

            <aside className="spottr-sidebar surface-card panel">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Unified Score</h2>
                  <p className="kpi-sub">Shared across Gym &amp; Meals</p>
                </div>
                <span className="delta-pill">{comboMultiplier}</span>
              </div>

              <div className="score-hero">
                <strong>{unifiedScore}</strong>
                <span className="kpi-sub">Lvl {profile.level} · {profile.streak_days}d streak</span>
              </div>

              <div className="duo-strip">
                <div className="duo-stat">
                  <div className="kpi-sub">Calories</div>
                  <strong>{kcalPct}%</strong>
                  <div className="duo-meter"><span style={{ width: `${kcalPct}%` }} /></div>
                  <div className="kpi-sub">{summary.consumed_kcal} / {adjustedTargetKcal} kcal</div>
                </div>
                <div className="duo-stat">
                  <div className="kpi-sub">Protein</div>
                  <strong>{proteinPct}%</strong>
                  <div className="duo-meter"><span style={{ width: `${proteinPct}%` }} /></div>
                  <div className="kpi-sub">{summary.protein_g}g / {proteinTargetG}g</div>
                </div>
                <div className="duo-stat">
                  <div className="kpi-sub">Level XP</div>
                  <strong>{xpPct}%</strong>
                  <div className="duo-meter"><span style={{ width: `${xpPct}%` }} /></div>
                  <div className="kpi-sub">{profile.xp} / {profile.next_level_xp} XP</div>
                </div>
              </div>

              <div className="subcard" style={{ marginTop: 12 }}>
                <strong>Shield HP: {profile.shield_hp}</strong>
                <p className="kpi-sub">
                  Burned today: {summary.burned_kcal} kcal · Net: {summary.net_kcal} kcal
                </p>
              </div>
            </aside>
          </div>

          <nav className="mobile-thumb-bar" aria-label="Quick Actions">
            <button
              type="button"
              className={`btn ${activeTab === "gym" ? "btn-brand" : ""}`}
              onClick={() => setActiveTab("gym")}
            >
              Gym
            </button>
            <button
              type="button"
              className={`btn ${activeTab === "meals" ? "btn-brand" : ""}`}
              onClick={() => setActiveTab("meals")}
            >
              Meals
            </button>
            <button
              type="button"
              className={`btn btn-voice ${recording ? "is-recording" : ""}`}
              disabled={loading}
              onClick={toggleVoice}
            >
              {recording ? "Stop" : "Voice"}
            </button>
          </nav>
        </>
      )}

      {renderToastStack()}
    </div>
  );
}