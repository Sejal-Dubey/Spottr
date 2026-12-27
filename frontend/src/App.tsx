import { useEffect, useRef, useState } from "react";


const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8001";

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

      <main className="spottr-page grid-12">
        <header className="topbar surface-overlay col-12">
          <div className="brand-group">
            <div className="brand-badge">S</div>
            <div>
              <h1 className="brand-title">Spottr</h1>
              <div className="meta-strip">
                <span className="pill">
                  Lv.{profile.level} · {profile.xp}/{profile.next_level_xp} XP
                  <span className="xp-track"><span className="xp-fill" style={{ width: `${xpPct}%` }} /></span>
                </span>
                <span className="pill">Shield {profile.shield_hp}/100</span>
                <span>{profile.dietary_pref}</span>
              </div>
            </div>
          </div>

          <div className="actions-bar">
            <select
              className="control"
              aria-label="Coach language"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
            >
              {supported_languages.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>

            <button
              type="button"
              className={`btn ${recording ? "btn-recording" : "btn-brand"}`}
              onClick={toggleVoice}
              disabled={loading}
            >
              {recording && <span className="rec-dot" />}
              {recording ? "Stop WAV" : "Voice Log"}
            </button>

            <label className="btn">
              Scan Plate
              <input type="file" accept="image/*" hidden onChange={handleScanImage} disabled={loading} />
            </label>

            <button
              type="button"
              className="btn"
              onClick={() => setGlassMode((g) => !g)}
              aria-pressed={glassMode}
            >
              {glassMode ? "Glass: On" : "Solid"}
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label="Toggle dark or light theme"
            >
              {theme === "light" ? "Dark Mode" : "Light Mode"}
            </button>
          </div>
        </header>

        <section className="surface-raised kpi-card col-4">
          <div className="kpi-label">Consumed vs Target</div>
          <div className="kpi-number">
            {summary.consumed_kcal} <span className="kpi-denom">/ {summary.daily_target_kcal} kcal</span>
          </div>
          <div className="bar-track">
            <div className={`bar-fill ${isSurplus ? "amber" : ""}`} style={{ width: `${kcalPct}%` }} />
          </div>
          <div className="kpi-sub">P: {summary.protein_g}g · C: {summary.carbs_g}g · F: {summary.fats_g}g</div>
        </section>

        <section className="surface-raised kpi-card col-4">
          <div className="kpi-label">{isSurplus ? "Calorie Surplus" : "Remaining Budget"}</div>
          <div className="kpi-number" style={{ color: isSurplus ? "var(--sys-amber-text)" : "var(--brand-text)" }}>
            {isSurplus ? `+${summary.surplus_kcal} kcal` : `${summary.remaining_kcal} kcal`}
          </div>
          <div className="kpi-sub">Burned: {summary.burned_kcal} kcal · Net: {summary.net_kcal} kcal</div>
        </section>

        <section className="surface-raised kpi-card col-4">
          <div className="kpi-label">Streak & Badges · {profile.streak_days}d</div>
          <div className="chips-wrap">
            {profile.badges.map((b) => (
              <span key={b} className="badge-tag">{b}</span>
            ))}
          </div>
        </section>

        <div className="surface-overlay coach-card col-12" role="status" aria-live="polite">
          <p className="coach-copy">
            <strong>Coach:</strong> {coachMsg} {loading && "· Syncing..."}
          </p>
          {lastAudio && (
            <button type="button" className="btn" onClick={() => playAudio(lastAudio)}>
              Replay Voice
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="alert-box col-12" role="alert">
            <span className="alert-icon">!</span>
            <span>{errorMsg}</span>
          </div>
        )}

        <section className="surface-raised panel col-6">
          <div className="panel-head">
            <h2 className="panel-title">Burn Quests</h2>
            <button
              type="button"
              className="link-subtle"
              onClick={() => setShowSwaps((v) => !v)}
            >
              {showSwaps ? "Hide Smart Swaps" : `Smart Swaps (${smart_swaps.length})`}
            </button>
          </div>

          {burn_quests.map((q) => (
            <div key={q.id} className="quest-row">
              <div>
                <div style={{ fontWeight: 700 }}>{q.exercise}</div>
                <div className="kpi-sub" style={{ marginTop: 3 }}>
                  {q.minutes} min · ~{q.estimated_burn_kcal} kcal · +{q.xp_reward} XP · {q.badge}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-brand"
                onClick={() => handleCompleteQuest(q)}
                disabled={loading}
              >
                Complete
              </button>
            </div>
          ))}

          {showSwaps && (
            <div style={{ marginTop: 16 }}>
              <div className="panel-head">
                <h3 className="panel-title" style={{ fontSize: "0.95rem" }}>Smart Swaps</h3>
                <span className="kpi-sub" style={{ marginTop: 0 }}>Progressive disclosure</span>
              </div>
              <div className="swap-grid">
                {smart_swaps.map((s) => (
                  <div key={s.meal} className="swap-tile">
                    <div className="swap-tag">{s.tag}</div>
                    <div style={{ fontWeight: 700, fontSize: "0.875rem", marginTop: 4 }}>{s.meal}</div>
                    <div className="kpi-sub" style={{ marginTop: 3 }}>{s.kcal} kcal · {s.protein_g}g protein</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="surface-raised panel col-6">
          <div className="panel-head">
            <h2 className="panel-title">Meal Log</h2>
            <span className="kpi-sub" style={{ marginTop: 0 }}>{meals.length} today</span>
          </div>

          <form onSubmit={handleLogMeal} className="composer">
            <input
              className="input-field"
              value={mealText}
              onChange={(e) => setMealText(e.target.value)}
              placeholder="e.g. sham ko 1 samosa aur chai"
            />
            <button type="submit" className="btn btn-brand" disabled={loading}>
              Log
            </button>
          </form>

          <div className="chips-wrap" style={{ marginBottom: 14 }}>
            {QUICK_MEALS.map((sample) => (
              <button
                key={sample}
                type="button"
                className="link-subtle"
                onClick={() => setMealText(sample)}
              >
                + {sample}
              </button>
            ))}
          </div>

          {meals.length === 0 ? (
            <p className="kpi-sub">No meals logged today yet. Type, speak, or scan a plate.</p>
          ) : (
            meals.map((m) => {
              const open = !!expandedMealIds[m.id];
              return (
                <div key={m.id} className="meal-item">
                  <div className="meal-top">
                    <div>
                      <strong>{m.item}</strong>
                      <span className="source-tag">{m.source}</span>
                      <div className="kpi-sub" style={{ marginTop: 4 }}>
                        <button
                          type="button"
                          className="link-subtle"
                          onClick={() => toggleMealDetails(m.id)}
                        >
                          {open ? "Hide macros & tip" : "Macros & coach tip"}
                        </button>
                      </div>
                    </div>
                    <div style={{ fontWeight: 800, whiteSpace: "nowrap" }}>{m.calories} kcal</div>
                  </div>

                  {open && (
                    <div className="disclosure-panel">
                      <div>P: {m.protein_g}g · C: {m.carbs_g}g · F: {m.fats_g}g</div>
                      {m.coach_tip && <div style={{ marginTop: 4 }}>Tip: {m.coach_tip}</div>}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </section>
      </main>
    </div>
  );
}