import { useEffect, useRef, useState } from "react";
import { CoachHub } from "./components/CoachHub";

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
  source: string;
  coach_tip: string;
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
  const [state, setState] = useState<DashboardState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mealText, setMealText] = useState("");
  const [lang, setLang] = useState("hi-IN");
  const [coachMsg, setCoachMsg] = useState("Ready to log your next meal or samosa recovery quest.");
  const [lastAudio, setLastAudio] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [glassMode, setGlassMode] = useState(true);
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

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 44;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 36;
      document.documentElement.style.setProperty("--orb-x", `${nx.toFixed(1)}px`);
      document.documentElement.style.setProperty("--orb-y", `${ny.toFixed(1)}px`);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, []);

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
      applyResponse(await res.json());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Plate scan failed.";
      setErrorMsg(msg);
      setCoachMsg(msg);
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  };

  const toggleMealDetails = (id: number) => {
    setExpandedMealIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!state) {
    return (
      <div className={glassMode ? "glass-enabled" : ""}>
        <div className="ambient-bg" aria-hidden="true">
          <div className="ambient-orb orb-1" />
          <div className="ambient-orb orb-2" />
          <div className="ambient-orb orb-3" />
        </div>
        <div className="spottr-page">
          <CoachHub onStatusMessage={(m) => setCoachMsg(m)} />
          <div className="surface-overlay panel">
            <h2 className="panel-title">{errorMsg ? "Spottr Backend Error" : "Loading Spottr..."}</h2>
            <p className="kpi-sub">Target: <code>{API_BASE}</code></p>
            {errorMsg && (
              <div className="alert-box" role="alert">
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
        </div>
      </div>
    );
  }

  const { profile, summary, burn_quests, smart_swaps, meals, supported_languages } = state;
  const kcalPct = Math.min(100, Math.round((summary.consumed_kcal / Math.max(1, summary.daily_target_kcal)) * 100));
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, profile.next_level_xp)) * 100));
  const isSurplus = summary.surplus_kcal > 0;

  return (
    <div className={glassMode ? "glass-enabled" : ""}>
      <div className="ambient-bg" aria-hidden="true">
        <div className="ambient-orb orb-1" />
        <div className="ambient-orb orb-2" />
        <div className="ambient-orb orb-3" />
      </div>

      <div className="spottr-page">
        <header className="surface-overlay panel" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h1 className="panel-title">Spottr · Hit the Gym Coach</h1>
              <p className="kpi-sub">{coachMsg}</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn" onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}>
                {theme === "light" ? "Dark" : "Light"}
              </button>
              <button className="btn" onClick={() => setGlassMode((g) => !g)}>
                {glassMode ? "Glass: ON" : "Glass: OFF"}
              </button>
              {lastAudio && (
                <button className="btn" onClick={() => playAudio(lastAudio)}>
                  Replay Voice
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Modular Coach Hub right above the main dashboard grid */}
        <CoachHub onStatusMessage={(m) => setCoachMsg(m)} />

        <main className="dashboard-grid">
          <section className="surface-overlay panel">
            <h2 className="panel-title">Daily Targets & XP</h2>
            <p className="kpi-sub">
              Calories: {summary.consumed_kcal} / {summary.daily_target_kcal} kcal ({kcalPct}%) · Burned: {summary.burned_kcal} kcal
            </p>
            <p className="kpi-sub">
              Level {profile.level} · {profile.xp} / {profile.next_level_xp} XP ({xpPct}%) · Shield {profile.shield_hp} HP
            </p>
            <p className="kpi-sub">
              Macros: P {summary.protein_g}g · C {summary.carbs_g}g · F {summary.fats_g}g
            </p>
            {isSurplus && (
              <div className="alert-box" role="status" style={{ marginTop: 10 }}>
                Surplus alert: {summary.surplus_kcal} kcal over net target.
              </div>
            )}
          </section>

          <section className="surface-overlay panel">
            <h2 className="panel-title">Voice & Text Meal Logger</h2>
            <form onSubmit={handleLogMeal} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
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
                Scan Plate
                <input type="file" accept="image/*" hidden onChange={handleScanImage} />
              </label>
              <button className="btn" type="button" onClick={() => setShowSwaps((s) => !s)}>
                {showSwaps ? "Hide Swaps" : `Smart Swaps (${smart_swaps.length})`}
              </button>
            </div>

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
                  <div key={s.meal} className="surface-overlay" style={{ padding: 10, borderRadius: 10 }}>
                    <strong>{s.meal}</strong> — {s.kcal} kcal · {s.protein_g}g protein ({s.tag})
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="surface-overlay panel">
            <h2 className="panel-title">Burn Quests</h2>
            <div style={{ display: "grid", gap: 8 }}>
              {burn_quests.map((q) => (
                <div key={q.id} className="surface-overlay" style={{ padding: 10, borderRadius: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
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

          <section className="surface-overlay panel">
            <h2 className="panel-title">Today&apos;s Meals ({meals.length})</h2>
            <div style={{ display: "grid", gap: 8 }}>
              {meals.map((m) => (
                <div key={m.id} className="surface-overlay" style={{ padding: 10, borderRadius: 10 }}>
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
      </div>
    </div>
  );
}