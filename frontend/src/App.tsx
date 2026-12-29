import { useEffect, useRef, useState } from "react";
import "./styles/spottr-ui.css";
import { CoachHub, type CoachProfile, type CoachStage } from "./components/CoachHub";

const RAW_API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8001";
const API_BASE = RAW_API_BASE.replace(/\/+$/, "");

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
type PlateMeta = {
  item: string;
  calories: number;
  protein_g: number;
  fiber_g: number;
  iron_mg: number;
  calcium_mg: number;
  b12_mcg: number;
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
  "sham ko 1 samosa aur chai",
  "2 roti aur dal",
  "100g paneer tikka + salad",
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

export default function App() {
  const [stage, setStage] = useState<CoachStage>("landing");
  const [activeProfile, setActiveProfile] = useState<CoachProfile | null>(null);
  const [menuOpen, setMenuOpen] = useState<"settings" | "profile" | "alerts" | null>(null);

  const [state, setState] = useState<DashboardState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mealText, setMealText] = useState("");
  const [lang, setLang] = useState("hi-IN");
  const [coachMsg, setCoachMsg] = useState("Ready to log your next meal or samosa recovery quest.");
  const [lastAudio, setLastAudio] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [lastPlateMeta, setLastPlateMeta] = useState<PlateMeta | null>(null);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [showSwaps, setShowSwaps] = useState(false);
  const [expandedMealIds, setExpandedMealIds] = useState<Record<number, boolean>>({});

  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const playAudio = (b64?: string | null) => {
    if (!b64) return;
    setLastAudio(b64);
    const audio = new Audio(`data:audio/wav;base64,${b64}`);
    audio.play().catch(() => {});
  };

  const loadDashboard = async () => {
    setErrorMsg(null);
    const res = await fetch(`${API_BASE}/api/dashboard`);
    if (!res.ok) throw new Error(await readErrorDetail(res));
    const data: DashboardState = await res.json();
    setState(data);
    setLang(data.profile.preferred_lang || "hi-IN");
  };

  useEffect(() => {
    loadDashboard().catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : "Could not reach backend.";
      setErrorMsg(msg);
      setCoachMsg(msg);
    });
  }, []);

  const applyResponse = (data: {
    coach_message?: string;
    audio_base64?: string | null;
    state?: DashboardState;
    transcript?: string;
  }) => {
    setErrorMsg(null);
    const prefix = data.transcript ? `Heard "${data.transcript}" — ` : "";
    if (data.coach_message) setCoachMsg(prefix + data.coach_message);
    if (data.state) setState(data.state);
    playAudio(data.audio_base64);
  };

  const handleLogMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mealText.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/log-meal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meal_text: mealText, language: lang, speak_reply: true }),
      });
      if (!res.ok) throw new Error(await readErrorDetail(res));
      applyResponse(await res.json());
      setMealText("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Meal log failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteQuest = async (q: BurnQuest) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/complete-quest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          exercise: q.exercise,
          minutes: q.minutes,
          burned_kcal: q.estimated_burn_kcal,
          xp_reward: q.xp_reward,
        }),
      });
      if (!res.ok) throw new Error(await readErrorDetail(res));
      applyResponse(await res.json());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Quest update failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
    } finally {
      setLoading(false);
    }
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
        setErrorMsg("Recording too short. Speak for at least 1 second.");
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
        applyResponse(await res.json());
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Voice log failed.";
        setErrorMsg(msg);
        setCoachMsg(msg);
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
    } catch (err: unknown) {
      cleanupAudio();
      const msg = err instanceof Error ? err.message : "Microphone permission denied.";
      setErrorMsg(msg);
      setCoachMsg(msg);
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
      applyResponse(payload);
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
      setCoachMsg(data.nudge || `Updated today's workout after ${meta.item}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Adjustment failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const toggleMealDetails = (id: number) => {
    setExpandedMealIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const initials = (activeProfile?.username || "SP").slice(0, 2).toUpperCase();
  const notifications = activeProfile?.notifications || [];

  const renderTopbar = (subtitle: string) => (
    <header className="spottr-topbar surface-card" onClick={(e) => e.stopPropagation()}>
      <button className="brand-lockup" type="button" data-tooltip="Spottr Home" onClick={() => setStage("landing")}>
        <SpottrLogo />
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="brand-title">Spottr</span>
            <span className="brand-pill">Hit the Gym</span>
          </div>
          <p className="kpi-sub" style={{ marginTop: 0 }}>{subtitle}</p>
        </div>
      </button>

      <div className="topbar-actions">
        <button
          className="icon-btn"
          type="button"
          data-tooltip={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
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
              <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); setStage("wizard"); }}>
                Edit Goals (Wizard)
              </button>
              {lastAudio && (
                <button className="menu-item" type="button" onClick={() => { setMenuOpen(null); playAudio(lastAudio); }}>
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
          onStageChange={setStage}
          onProfileChange={setActiveProfile}
          languageCode={lang}
          mealsCount={0}
          proteinLoggedG={0}
          consumedKcalToday={0}
          onStatusMessage={(m) => setCoachMsg(m)}
          onPlayAudio={(b64) => playAudio(b64)}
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
              onClick={() => loadDashboard().catch((e) => setErrorMsg(String(e)))}
            >
              Retry Connection
            </button>
          </div>
        )}
      </div>
    );
  }

  const { profile, summary, burn_quests, smart_swaps, meals, supported_languages } = state;
  const kcalPct = Math.min(100, Math.round((summary.consumed_kcal / Math.max(1, summary.daily_target_kcal)) * 100));
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, profile.next_level_xp)) * 100));
  const isSurplus = summary.surplus_kcal > 0;

  return (
    <div className="spottr-page" onClick={() => setMenuOpen(null)}>
      {renderTopbar(coachMsg)}

      <CoachHub
        stage={stage}
        onStageChange={setStage}
        onProfileChange={setActiveProfile}
        languageCode={lang}
        mealsCount={meals.length}
        proteinLoggedG={summary.protein_g}
        consumedKcalToday={summary.consumed_kcal}
        onStatusMessage={(m) => setCoachMsg(m)}
        onPlayAudio={(b64) => playAudio(b64)}
      />

      {stage === "hub" && (
        <main className="focus-grid">
          <section className="surface-card panel">
            <h2 className="panel-title">Daily Targets &amp; XP</h2>
            <p className="kpi-sub">
              Calories: {summary.consumed_kcal} / {summary.daily_target_kcal} kcal ({kcalPct}%) · Burned: {summary.burned_kcal} kcal
            </p>
            <div className="duo-meter">
              <span style={{ width: `${kcalPct}%` }} />
            </div>
            <p className="kpi-sub" style={{ marginTop: 10 }}>
              Level {profile.level} · {profile.xp} / {profile.next_level_xp} XP ({xpPct}%) · Shield {profile.shield_hp} HP
            </p>
            <div className="duo-meter">
              <span style={{ width: `${xpPct}%` }} />
            </div>
            <p className="kpi-sub" style={{ marginTop: 10 }}>
              Macros: P {summary.protein_g}g · C {summary.carbs_g}g · F {summary.fats_g}g
            </p>
            {isSurplus && (
              <div className="alert-box" role="status" style={{ marginTop: 10 }}>
                Surplus alert: {summary.surplus_kcal} kcal over net target.
              </div>
            )}
          </section>

          <section className="surface-card panel">
            <h2 className="panel-title">Voice &amp; Text Meal Logger</h2>
            <form onSubmit={handleLogMeal} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              <select className="input" value={lang} onChange={(e) => setLang(e.target.value)} style={{ maxWidth: 170 }}>
                {supported_languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <input
                className="input"
                style={{ flex: 1, minWidth: 200 }}
                value={mealText}
                onChange={(e) => setMealText(e.target.value)}
                placeholder="e.g. 2 roti, dal, aur bhindi"
              />
              <button className="btn btn-brand" type="submit" disabled={loading}>
                {loading ? "Logging..." : "Log Meal"}
              </button>
            </form>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              <button className="btn" type="button" disabled={loading} onClick={toggleVoice}>
                {recording ? "Stop & Transcribe" : "Record Voice (Saaras)"}
              </button>
              <label className="btn" style={{ cursor: "pointer" }}>
                Take Plate Photo
                <input type="file" accept="image/*" capture="environment" hidden onChange={handleScanImage} />
              </label>
              <label className="btn" style={{ cursor: "pointer" }}>
                Upload Plate
                <input type="file" accept="image/*" hidden onChange={handleScanImage} />
              </label>
              <button className="btn" type="button" onClick={() => setShowSwaps((s) => !s)}>
                {showSwaps ? "Hide Swaps" : `Smart Swaps (${smart_swaps.length})`}
              </button>
            </div>

            {lastPlateMeta && (
              <div className="subcard" style={{ marginTop: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <strong>{lastPlateMeta.item} · {lastPlateMeta.calories} kcal</strong>
                  {activeProfile && (
                    <button className="btn" type="button" disabled={loading} onClick={() => flagPlateAsUnplanned(lastPlateMeta)}>
                      Flag Unplanned → Adjust Workout
                    </button>
                  )}
                </div>
                <div className="micro-grid">
                  <span className="micro-chip">Protein: {lastPlateMeta.protein_g}g</span>
                  <span className="micro-chip">Fiber: {lastPlateMeta.fiber_g}g</span>
                  <span className="micro-chip">Iron: {lastPlateMeta.iron_mg}mg</span>
                  <span className="micro-chip">Calcium: {lastPlateMeta.calcium_mg}mg</span>
                  <span className="micro-chip">B12: {lastPlateMeta.b12_mcg}mcg</span>
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              {QUICK_MEALS.map((qm) => (
                <button key={qm} className="btn" type="button" onClick={() => setMealText(qm)}>
                  {qm}
                </button>
              ))}
            </div>

            {showSwaps && (
              <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
                {smart_swaps.map((s) => (
                  <div key={s.meal} className="subcard">
                    <strong>{s.meal}</strong> — {s.kcal} kcal · {s.protein_g}g protein ({s.tag})
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="surface-card panel">
            <h2 className="panel-title">Burn Quests</h2>
            <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
              {burn_quests.map((q) => (
                <div
                  key={q.id}
                  className="quest-row"
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}
                >
                  <div>
                    <strong>{q.exercise}</strong>
                    <div className="kpi-sub">
                      {q.minutes} min · ~{q.estimated_burn_kcal} kcal · +{q.xp_reward} XP
                    </div>
                  </div>
                  <button className="btn btn-brand" disabled={loading} onClick={() => handleCompleteQuest(q)}>
                    Complete
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-card panel">
            <h2 className="panel-title">Today&apos;s Meals ({meals.length})</h2>
            <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
              {meals.map((m) => (
                <div key={m.id} className="quest-row">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>{m.item}</strong>
                    <button className="btn" type="button" onClick={() => toggleMealDetails(m.id)}>
                      {expandedMealIds[m.id] ? "Less" : `${m.calories} kcal`}
                    </button>
                  </div>
                  {expandedMealIds[m.id] && (
                    <p className="kpi-sub" style={{ marginTop: 6 }}>
                      {m.calories} kcal · P {m.protein_g}g · C {m.carbs_g}g · F {m.fats_g}g · {m.coach_tip}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}