import React, { useEffect, useState } from "react";

const RAW_BASE = import.meta.env.VITE_API_BASE || "[http://127.0.0.1:8001](http://127.0.0.1:8001)";
const API_BASE = RAW_BASE.replace(/\/+$/, "");
const STORAGE_KEY = "spottr_coach_snapshot_v1";

export interface CoachProfile {
  username: string;
  language: string;
  goal_type: string;
  target_delta: string;
  diet_preference: string;
  weight_kg: number;
  daily_calorie_target: number;
  protein_target_g: number;
  step_target: number;
  workout_days: number;
  steps_today: number;
  workout_done_today: number;
  streak_days: number;
  xp: number;
  plan?: {
    summary?: string;
    workout_split?: Array<{ day: string; focus: string; exercises: string[] }>;
    diet_blueprint?: Record<string, string>;
    grocery_list?: Record<string, string[]>;
  };
}

interface Props {
  onStatusMessage?: (msg: string) => void;
}

export const CoachHub: React.FC<Props> = ({ onStatusMessage }) => {
  const [profile, setProfile] = useState<CoachProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CoachProfile) : null;
    } catch {
      return null;
    }
  });
  const [mode, setMode] = useState<"login" | "wizard" | "hub">(profile ? "hub" : "login");
  const [username, setUsername] = useState(profile?.username || "demo_athlete");
  const [pin, setPin] = useState("1234");
  const [language, setLanguage] = useState(profile?.language || "Hinglish");
  const [goalType, setGoalType] = useState(profile?.goal_type || "Lose Weight & Inches");
  const [targetDelta, setTargetDelta] = useState(profile?.target_delta || "-3 kg / -1.5 inches in 6 weeks");
  const [dietPref, setDietPref] = useState(profile?.diet_preference || "Veg (No Egg)");
  const [weightKg, setWeightKg] = useState(profile?.weight_kg || 58);
  const [kcalTarget, setKcalTarget] = useState(profile?.daily_calorie_target || 1700);
  const [proteinTarget, setProteinTarget] = useState(profile?.protein_target_g || 90);
  const [stepTarget, setStepTarget] = useState(profile?.step_target || 9000);
  const [workoutDays, setWorkoutDays] = useState(profile?.workout_days || 4);

  const [stepsInput, setStepsInput] = useState<number>(profile?.steps_today || 5200);
  const [workoutDoneInput, setWorkoutDoneInput] = useState<boolean>(Boolean(profile?.workout_done_today));
  const [tab, setTab] = useState<"workout" | "diet" | "groceries">("workout");
  const [checkedGroceries, setCheckedGroceries] = useState<Record<string, boolean>>({});
  const [nudge, setNudge] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const saveSnapshot = (p: CoachProfile) => {
    setProfile(p);
    setUsername(p.username);
    setStepsInput(p.steps_today || 0);
    setWorkoutDoneInput(Boolean(p.workout_done_today));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      // Ignore storage quota errors
    }
  };

  // Auto-restore cached profile if Render restarted and forgot the user
  useEffect(() => {
    if (!profile) return;
    fetch(`${API_BASE}/api/coach/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile }),
    }).catch(() => {});
  }, []);

  const signIn = async (demo = false) => {
    setError("");
    setBusy(true);
    try {
      const targetUser = demo ? "demo_athlete" : username.trim() || "demo_athlete";
      const targetPin = demo ? "1234" : pin.trim() || "1234";
      const res = await fetch(`${API_BASE}/api/coach/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: targetUser, pin: targetPin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Sign-in failed");
      saveSnapshot(data.profile);
      setMode("hub");
      onStatusMessage?.(`Signed in as ${data.profile.username}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unable to sign in");
    } finally {
      setBusy(false);
    }
  };

  const generatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/coach/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim() || "demo_athlete",
          pin: pin.trim() || "1234",
          language,
          goal_type: goalType,
          target_delta: targetDelta,
          diet_preference: dietPref,
          weight_kg: Number(weightKg),
          daily_calorie_target: Number(kcalTarget),
          protein_target_g: Number(proteinTarget),
          step_target: Number(stepTarget),
          workout_days: Number(workoutDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Plan generation failed");
      saveSnapshot(data.profile);
      setMode("hub");
      setNudge("Personalized gym split, diet blueprint, and grocery list ready.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to generate plan");
    } finally {
      setBusy(false);
    }
  };

  const submitCheckin = async () => {
    if (!profile) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/coach/checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: profile.username,
          steps_completed: Number(stepsInput),
          workout_done: workoutDoneInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Check-in failed");
      saveSnapshot(data.profile);
      setNudge(data.nudge);
      onStatusMessage?.(data.nudge);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Check-in failed");
    } finally {
      setBusy(false);
    }
  };

  const triggerStepReminder = async () => {
    const remaining = Math.max(0, (profile?.step_target || 9000) - Number(stepsInput));
    const text = `Spottr Nudge: ${remaining.toLocaleString()} steps left & ${profile?.workout_days || 4}x/wk gym goal.`;
    if (!("Notification" in window)) {
      setNudge(`${text} (Browser notifications unsupported—banner shown here.)`);
      return;
    }
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm === "granted") {
      new Notification("Spottr · Hit the Gym", { body: text });
      setNudge("Browser step reminder sent.");
    } else {
      setNudge(`${text} (Notifications blocked—enable in browser settings for alerts.)`);
    }
  };

  const exportBackup = () => {
    if (!profile) return;
    const blob = new Blob([JSON.stringify({ profile }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `spottr-${profile.username}-backup.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const p = parsed?.profile || parsed;
      const res = await fetch(`${API_BASE}/api/coach/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: p }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Restore failed");
      saveSnapshot(data.profile);
      setMode("hub");
      setNudge("Restored profile & plan from JSON backup.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid backup JSON");
    } finally {
      e.target.value = "";
    }
  };

  if (mode === "login") {
    return (
      <section className="surface-overlay panel" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <h3 className="panel-title">Athlete Login & Goal Setup</h3>
          <button className="btn btn-brand" disabled={busy} onClick={() => signIn(true)}>
            1-Click Judge Demo
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginTop: 12 }}>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" />
          <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN (default 1234)" />
        </div>
        {error && <p className="alert-box" style={{ marginTop: 10 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button className="btn btn-brand" disabled={busy} onClick={() => signIn(false)}>
            {busy ? "Signing in..." : "Continue"}
          </button>
          <button className="btn" onClick={() => setMode("wizard")}>Set Goals & Plan</button>
          <label className="btn" style={{ cursor: "pointer" }}>
            Restore JSON
            <input type="file" accept="application/json" hidden onChange={importBackup} />
          </label>
        </div>
      </section>
    );
  }

  if (mode === "wizard") {
    return (
      <form onSubmit={generatePlan} className="surface-overlay panel" style={{ marginBottom: 16 }}>
        <h3 className="panel-title">Hit-the-Gym Goal & Diet Wizard</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginTop: 12 }}>
          <select className="input" value={goalType} onChange={(e) => setGoalType(e.target.value)}>
            <option>Lose Weight & Inches</option>
            <option>Build Lean Muscle</option>
            <option>Gym Consistency & Recomp</option>
          </select>
          <input className="input" value={targetDelta} onChange={(e) => setTargetDelta(e.target.value)} placeholder="e.g. -3 kg / -1.5 inches" />
          <select className="input" value={dietPref} onChange={(e) => setDietPref(e.target.value)}>
            <option>Veg (No Egg)</option>
            <option>Vegetarian + Egg</option>
            <option>Non-Veg</option>
          </select>
          <select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option>Hinglish</option>
            <option>Hindi</option>
            <option>English</option>
          </select>
          <input className="input" type="number" value={weightKg} onChange={(e) => setWeightKg(Number(e.target.value))} placeholder="Weight (kg)" />
          <input className="input" type="number" value={kcalTarget} onChange={(e) => setKcalTarget(Number(e.target.value))} placeholder="Daily kcal" />
          <input className="input" type="number" value={proteinTarget} onChange={(e) => setProteinTarget(Number(e.target.value))} placeholder="Protein (g)" />
          <input className="input" type="number" value={stepTarget} onChange={(e) => setStepTarget(Number(e.target.value))} placeholder="Step target" />
          <input className="input" type="number" min={1} max={7} value={workoutDays} onChange={(e) => setWorkoutDays(Number(e.target.value))} placeholder="Gym days/wk" />
        </div>
        {error && <p className="alert-box" style={{ marginTop: 10 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button className="btn btn-brand" type="submit" disabled={busy}>
            {busy ? "Generating Plan..." : "Generate Workout, Diet & Grocery Plan"}
          </button>
          <button className="btn" type="button" onClick={() => setMode(profile ? "hub" : "login")}>Cancel</button>
        </div>
      </form>
    );
  }

  const plan = profile?.plan || {};

  return (
    <section className="surface-overlay panel" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div>
          <h3 className="panel-title">
            🔥 {profile?.streak_days ?? 1}-Day Streak · {profile?.xp ?? 0} XP · @{profile?.username}
          </h3>
          <p className="kpi-sub">{plan.summary || `${profile?.goal_type} (${profile?.target_delta})`}</p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="btn" onClick={triggerStepReminder}>Step Nudge</button>
          <button className="btn" onClick={() => setMode("wizard")}>Edit Goals</button>
          <button className="btn" onClick={exportBackup}>Backup JSON</button>
          <button className="btn" onClick={() => setMode("login")}>Switch User</button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 12 }}>
        <input
          className="input"
          type="number"
          style={{ maxWidth: 160 }}
          value={stepsInput}
          onChange={(e) => setStepsInput(Number(e.target.value))}
          placeholder="Steps today"
        />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={workoutDoneInput} onChange={(e) => setWorkoutDoneInput(e.target.checked)} />
          Gym session done
        </label>
        <button className="btn btn-brand" disabled={busy} onClick={submitCheckin}>
          {busy ? "Saving..." : "Check In (+XP)"}
        </button>
      </div>

      {nudge && <p className="kpi-sub" style={{ marginTop: 8 }}>{nudge}</p>}
      {error && <p className="alert-box" style={{ marginTop: 8 }}>{error}</p>}

      <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
        {(["workout", "diet", "groceries"] as const).map((t) => (
          <button
            key={t}
            className={tab === t ? "btn btn-brand" : "btn"}
            onClick={() => setTab(t)}
          >
            {t === "groceries" ? "Grocery List" : t === "diet" ? "Diet Plan" : "Workout Split"}
          </button>
        ))}
      </div>

      {tab === "workout" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10, marginTop: 12 }}>
          {(plan.workout_split || []).map((d) => (
            <div key={d.day} className="surface-overlay" style={{ padding: 12, borderRadius: 12 }}>
              <strong>{d.day} — {d.focus}</strong>
              <ul style={{ margin: "6px 0 0 16px", fontSize: 13 }}>
                {d.exercises.map((ex) => <li key={ex}>{ex}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}

      {tab === "diet" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 12 }}>
          {Object.entries(plan.diet_blueprint || {}).map(([slot, desc]) => (
            <div key={slot} className="surface-overlay" style={{ padding: 12, borderRadius: 12 }}>
              <strong style={{ textTransform: "capitalize" }}>{slot}</strong>
              <p className="kpi-sub" style={{ marginTop: 4 }}>{desc}</p>
            </div>
          ))}
        </div>
      )}

      {tab === "groceries" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 12 }}>
          {Object.entries(plan.grocery_list || {}).map(([cat, items]) => (
            <div key={cat} className="surface-overlay" style={{ padding: 12, borderRadius: 12 }}>
              <strong>{cat}</strong>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
                {(items || []).map((item) => {
                  const key = `${cat}:${item}`;
                  return (
                    <label key={key} style={{ display: "flex", gap: 6, fontSize: 13, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={!!checkedGroceries[key]}
                        onChange={() => setCheckedGroceries((prev) => ({ ...prev, [key]: !prev[key] }))}
                      />
                      <span style={{ textDecoration: checkedGroceries[key] ? "line-through" : "none" }}>{item}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};