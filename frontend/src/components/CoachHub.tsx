import React, { useEffect, useState } from "react";

const RAW_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8001";
const API_BASE = RAW_BASE.replace(/\/+$/, "");
const STORAGE_KEY = "spottr_coach_snapshot_v1";

export type CoachStage = "landing" | "auth" | "wizard" | "hub" | "profile" | "guide";
export type ToastTone = "success" | "error" | "info";

export interface CoachNotification {
  id: string;
  title: string;
  body: string;
  type?: "goal" | "adjustment" | string;
}

export interface RewardItem {
  id: string;
  title: string;
  partner: string;
  cost_xp: number;
  code: string;
  tag: string;
  redeemed_at?: string;
}

export interface WorkoutLogEntry {
  id: number;
  date: string;
  exercise: string;
  duration_min: number;
  calories_burned: number;
  xp_earned: number;
  notes?: string;
}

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
  burned_kcal_today?: number;
  streak_days: number;
  xp: number;
  checkin_date?: string;
  priority_nutrients?: string[];
  selected_ingredients?: string[];
  workout_logs?: WorkoutLogEntry[];
  notifications?: CoachNotification[];
  redeemed_rewards?: RewardItem[];
  reward_catalog?: RewardItem[];
  nutrient_options?: string[];
  plan?: {
    summary?: string;
    workout_split?: Array<{ day: string; focus: string; exercises: string[] }>;
    diet_blueprint?: Record<string, string>;
    grocery_list?: Record<string, string[]>;
  };
}

interface Props {
  stage: CoachStage;
  activeHubTab?: "gym" | "meals";
  onStageChange: (stage: CoachStage) => void;
  onProfileChange?: (profile: CoachProfile | null) => void;
  languageCode?: string;
  mealsCount?: number;
  proteinLoggedG?: number;
  consumedKcalToday?: number;
  onStatusMessage?: (msg: string) => void;
  onPlayAudio?: (base64?: string | null) => void;
  onToast?: (message: string, tone?: ToastTone) => void;
}

const DEFAULT_NUTRIENTS = [
  "High Protein",
  "Iron & B12 (Veg Focus)",
  "High Fiber & Gut Health",
  "Low Glycemic / Fat Loss",
];

const VEG_NO_EGG_INGREDIENTS = [
  "Soya chunks",
  "Paneer (200g)",
  "Tofu",
  "Palak",
  "Rajma",
  "Masoor dal",
  "Sprouted moong",
  "Oats",
  "Besan",
  "Curd / Dahi",
];

const EGG_EXTRA_INGREDIENTS = ["Eggs"];
const NON_VEG_EXTRA_INGREDIENTS = ["Chicken breast", "Fish"];

function getDietIngredientSuggestions(dietPref: string): string[] {
  if (dietPref === "Vegetarian + Egg") {
    return [...EGG_EXTRA_INGREDIENTS, ...VEG_NO_EGG_INGREDIENTS];
  }
  if (dietPref === "Non-Veg") {
    return [...NON_VEG_EXTRA_INGREDIENTS, ...VEG_NO_EGG_INGREDIENTS];
  }
  return VEG_NO_EGG_INGREDIENTS;
}

const FALLBACK_REWARDS: RewardItem[] = [
  { id: "protein_bar_150", title: "₹150 Off Plant Protein Bar Box", partner: "WholeTruth / YogaBar Demo Perk", cost_xp: 200, code: "SPOTTRBAR150", tag: "Nutrition" },
  { id: "shaker_350", title: "Free Gym Shaker + Electrolytes Pack", partner: "Spottr Gear Store", cost_xp: 350, code: "HYDRATE350", tag: "Gear" },
  { id: "gym_pass_500", title: "7-Day Partner Gym / Cult Guest Pass", partner: "Spottr Fitness Network", cost_xp: 500, code: "GYMPASS500", tag: "Access" },
  { id: "whey_tub_750", title: "20% Off Veg Pea & Brown Rice Protein", partner: "Cosmix / Origin Demo Perk", cost_xp: 750, code: "PROVEG20", tag: "Supplement" },
];

export const CoachHub: React.FC<Props> = ({
  stage,
  activeHubTab = "gym",
  onStageChange,
  onProfileChange,
  languageCode = "hi-IN",
  mealsCount = 0,
  proteinLoggedG = 0,
  consumedKcalToday = 0,
  onStatusMessage,
  onPlayAudio,
  onToast,
}) => {
  const [profile, setProfile] = useState<CoachProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CoachProfile) : null;
    } catch {
      return null;
    }
  });

  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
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
  const [priorityNutrients, setPriorityNutrients] = useState<string[]>(
    profile?.priority_nutrients?.length ? profile.priority_nutrients : ["High Protein", "Iron & B12 (Veg Focus)"]
  );
  const [selectedIngredients, setSelectedIngredients] = useState<string[]>(
    profile?.selected_ingredients?.length ? profile.selected_ingredients : ["Soya chunks", "Palak"]
  );
  const [customIngredient, setCustomIngredient] = useState("");

  const [stepsInput, setStepsInput] = useState<number>(profile?.steps_today || 5400);
  const [workoutDoneInput, setWorkoutDoneInput] = useState<boolean>(Boolean(profile?.workout_done_today));
  const [tab, setTab] = useState<"quests" | "workout" | "diet" | "groceries" | "rewards">("quests");
  const [checkedGroceries, setCheckedGroceries] = useState<Record<string, boolean>>({});

  // Workout logger state
  const [exerciseName, setExerciseName] = useState("Upper Body Push + Core");
  const [durationMin, setDurationMin] = useState(35);
  const [caloriesBurned, setCaloriesBurned] = useState(220);

  // Unplanned meal monitor state
  const [unplannedMealName, setUnplannedMealName] = useState("");
  const [unplannedKcal, setUnplannedKcal] = useState(320);

  const [nudge, setNudge] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const saveSnapshot = (p: CoachProfile | null) => {
    setProfile(p);
    onProfileChange?.(p);
    if (!p) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      return;
    }
    setUsername(p.username);
    setLanguage(p.language || "Hinglish");
    setGoalType(p.goal_type || "Lose Weight & Inches");
    setTargetDelta(p.target_delta || "-3 kg / -1.5 inches in 6 weeks");
    setDietPref(p.diet_preference || "Veg (No Egg)");
    setWeightKg(p.weight_kg || 58);
    setKcalTarget(p.daily_calorie_target || 1700);
    setProteinTarget(p.protein_target_g || 90);
    setStepTarget(p.step_target || 9000);
    setWorkoutDays(p.workout_days || 4);
    setPriorityNutrients(p.priority_nutrients?.length ? p.priority_nutrients : ["High Protein"]);
    setSelectedIngredients(p.selected_ingredients || []);
    setStepsInput(p.steps_today || 0);
    setWorkoutDoneInput(Boolean(p.workout_done_today));
    const firstFocus = p.plan?.workout_split?.[0]?.focus;
    if (firstFocus) setExerciseName(firstFocus);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      // Ignore storage quota errors
    }
  };

  useEffect(() => {
    onProfileChange?.(profile);
    if (!profile) return;
    fetch(`${API_BASE}/api/coach/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile }),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setTab(activeHubTab === "gym" ? "workout" : "diet");
  }, [activeHubTab]);

  const toggleChip = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) {
      if (list.length > 1 || setter === setSelectedIngredients) {
        setter(list.filter((item) => item !== value));
      }
    } else {
      setter([...list, value]);
    }
  };

  const addCustomIngredient = () => {
    const trimmed = customIngredient.trim();
    if (!trimmed) {
      onToast?.("Enter an ingredient name first.", "info");
      return;
    }
    const exists = selectedIngredients.some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      setSelectedIngredients([...selectedIngredients, trimmed]);
      onToast?.(`Added "${trimmed}" to ingredients.`, "success");
    } else {
      onToast?.(`"${trimmed}" is already selected.`, "info");
    }
    setCustomIngredient("");
  };

  const signIn = async (demo = false, isNewSignup = false) => {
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
      setWizardStep(1);
      onStageChange(isNewSignup ? "wizard" : "hub");
      const msg = `Signed in as @${data.profile.username}`;
      onStatusMessage?.(msg);
      onToast?.(msg, "success");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Unable to sign in";
      setError(msg);
      onToast?.(msg, "error");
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
          username: profile?.username || username.trim() || "demo_athlete",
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
          priority_nutrients: priorityNutrients,
          selected_ingredients: selectedIngredients,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Plan generation failed");
      saveSnapshot(data.profile);
      setTab("workout");
      onStageChange("hub");
      const msg = `Saved plan & goals for @${data.profile.username}`;
      setNudge("Dynamic workout, diet, and ingredient grocery plan updated.");
      onStatusMessage?.(msg);
      onToast?.(msg, "success");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to generate plan";
      setError(msg);
      onToast?.(msg, "error");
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
      onToast?.(data.nudge || "Daily check-in saved.", "success");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Check-in failed";
      setError(msg);
      onToast?.(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const submitWorkoutLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !exerciseName.trim()) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/coach/log-workout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: profile.username,
          exercise: exerciseName.trim(),
          duration_min: Number(durationMin),
          calories_burned: Number(caloriesBurned),
          notes: "Logged from CoachHub",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Workout log failed");
      saveSnapshot(data.profile);
      setNudge(data.nudge);
      onStatusMessage?.(data.nudge);
      onToast?.(data.nudge || "Workout logged.", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Workout log failed";
      setError(msg);
      onToast?.(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const submitUnplannedMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !unplannedMealName.trim()) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/coach/unplanned-meal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: profile.username,
          meal_name: unplannedMealName.trim(),
          calories: Number(unplannedKcal),
          current_consumed_kcal: consumedKcalToday,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Surplus adjustment failed");
      saveSnapshot(data.profile);
      setUnplannedMealName("");
      setTab("workout");
      setNudge(data.nudge);
      onStatusMessage?.(data.nudge);
      onToast?.(data.nudge || "Adjusted workout for surplus meal.", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Surplus adjustment failed";
      setError(msg);
      onToast?.(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const redeemReward = async (rewardId: string) => {
    if (!profile) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/coach/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: profile.username, reward_id: rewardId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not redeem reward");
      saveSnapshot(data.profile);
      setNudge(data.nudge);
      onStatusMessage?.(data.nudge);
      onToast?.(data.nudge || "Reward redeemed!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Redemption failed";
      setError(msg);
      onToast?.(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const triggerVoiceNudge = async () => {
    if (!profile) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/coach/nudge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: profile.username, language_code: languageCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Voice nudge failed");
      setNudge(data.nudge);
      onStatusMessage?.(data.nudge);
      onToast?.(data.nudge || "Coach nudge ready.", "info");
      if (data.audio_base64) {
        onPlayAudio?.(data.audio_base64);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Voice nudge failed";
      setError(msg);
      onToast?.(msg, "error");
    } finally {
      setBusy(false);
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
    onToast?.(`Exported backup for @${profile.username}`, "success");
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
      onStageChange("hub");
      const msg = `Restored @${data.profile.username} from backup.`;
      setNudge(msg);
      onStatusMessage?.(msg);
      onToast?.(msg, "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid backup JSON";
      setError(msg);
      onToast?.(msg, "error");
    } finally {
      e.target.value = "";
    }
  };

  if (stage === "landing") {
    return (
      <section className="surface-card hero-card">
        <div>
          <span className="brand-pill">Sarvam AI · Track 2 Hit the Gym</span>
          <h1 className="hero-title">Train your streak. Log desi meals by voice.</h1>
          <p className="hero-copy">
            Priority nutrients, dynamic ingredient groceries, auto-adjusted workouts on surplus meals, and XP protein vouchers.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn btn-brand btn-lg" type="button" onClick={() => onStageChange("auth")}>
              Sign Up / Log In
            </button>
            <button className="btn btn-lg" type="button" disabled={busy} onClick={() => signIn(true, false)}>
              {busy ? "Loading Demo..." : "1-Click Judge Demo"}
            </button>
            <button className="btn btn-lg" type="button" onClick={() => onStageChange("guide")}>
              How to Use
            </button>
            <label className="btn btn-lg" style={{ cursor: "pointer" }}>
              Restore JSON
              <input type="file" accept="application/json" hidden onChange={importBackup} />
            </label>
          </div>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <div className="subcard">
            <strong>Nutrient &amp; Pantry Wizard</strong>
            <p className="kpi-sub">Builds groceries and meal notes around your chosen ingredients.</p>
          </div>
          <div className="subcard">
            <strong>Surplus → Workout Finisher</strong>
            <p className="kpi-sub">Unplanned treats add a recovery finisher to today&apos;s split.</p>
          </div>
          <div className="subcard">
            <strong>XP Reward Vouchers</strong>
            <p className="kpi-sub">Redeem XP for protein bar discounts, shakers, and gym passes.</p>
          </div>
        </div>
      </section>
    );
  }

  if (stage === "auth") {
    return (
      <section className="surface-card panel" style={{ maxWidth: 520, margin: "24px auto" }}>
        <span className="brand-pill">Member Gate</span>
        <h2 className="panel-title" style={{ marginTop: 8, fontSize: "1.3rem" }}>Log In or Create Athlete ID</h2>
        <p className="kpi-sub">New accounts launch the 3-step wizard once; returning members jump straight to Hub.</p>
        <div className="duo-strip">
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" />
          <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN (1234)" />
        </div>
        {error && <div className="alert-box" style={{ marginTop: 12 }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button className="btn btn-brand" type="button" disabled={busy} onClick={() => signIn(false, true)}>
            Create Account &amp; Start
          </button>
          <button className="btn" type="button" disabled={busy} onClick={() => signIn(false, false)}>Log In</button>
          <button className="btn" type="button" onClick={() => onStageChange("guide")}>How to Use</button>
          <button className="btn" type="button" onClick={() => onStageChange("landing")}>Back</button>
        </div>
      </section>
    );
  }

  if (stage === "guide") {
    const steps = [
      {
        badge: "Step 1 · Onboarding",
        title: "Create ID or Launch 1-Click Demo",
        body: "Sign up with a username & PIN to complete the 3-step Wizard (goal, diet preference, priority nutrients, and kitchen ingredients), or click 1-Click Judge Demo to explore immediately.",
      },
      {
        badge: "Step 2 · Meals Tab",
        title: "Log Desi Meals by Text, Voice, or Plate Photo",
        body: "Write any meal freely, tap Voice Log (indigo while idle, amber while recording) in Hindi/Hinglish or 9 Indian languages, or upload a plate photo for macro and micronutrient estimates.",
      },
      {
        badge: "Step 3 · Gym Tab",
        title: "Log Workouts, Check In & Complete Burn Quests",
        body: "Log custom sets, record daily steps, or complete one-tap Burn Quests. Flagging an unplanned treat adds a recovery finisher to keep your net target on track.",
      },
      {
        badge: "Step 4 · Unified Score & Rewards",
        title: "Keep Your Streak, Shield HP & Redeem XP",
        body: "Logging both meals and workouts activates a 1.2x combo multiplier, protects Shield HP, and builds XP redeemable for protein bar vouchers, shakers, and gym passes.",
      },
    ];

    return (
      <section className="surface-card panel" style={{ maxWidth: 840, margin: "16px auto" }}>
        <div className="panel-head" style={{ flexWrap: "wrap", gap: 10 }}>
          <div>
            <span className="brand-pill">Quickstart Walkthrough</span>
            <h2 className="panel-title" style={{ marginTop: 6, fontSize: "1.35rem" }}>How to Use Spottr</h2>
            <p className="kpi-sub">Everything connects across a single 2-tab Gym and Meals loop.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {profile ? (
              <button className="btn btn-brand" type="button" onClick={() => onStageChange("hub")}>
                Back to Hub
              </button>
            ) : (
              <button className="btn btn-brand" type="button" disabled={busy} onClick={() => signIn(true, false)}>
                {busy ? "Loading Demo..." : "Try 1-Click Demo"}
              </button>
            )}
            <button className="btn" type="button" onClick={() => onStageChange("landing")}>
              Home
            </button>
          </div>
        </div>

        <div className="duo-strip" style={{ marginTop: 14 }}>
          {steps.map((s) => (
            <div key={s.badge} className="subcard">
              <span className="badge-pill">{s.badge}</span>
              <strong style={{ display: "block", marginTop: 8 }}>{s.title}</strong>
              <p className="kpi-sub" style={{ marginTop: 4 }}>{s.body}</p>
            </div>
          ))}
        </div>

        <div className="subcard" style={{ marginTop: 14 }}>
          <strong>Practical Tips</strong>
          <div className="kpi-sub" style={{ marginTop: 6, display: "grid", gap: 4 }}>
            <span>• <strong>Voice Logging:</strong> Speak for at least 1 second (e.g., &ldquo;2 roti aur masoor dal&rdquo;), then tap Stop Voice.</span>
            <span>• <strong>Custom Pantry:</strong> In Wizard Step 2, start from diet-aware chips or add any custom ingredient and press Enter.</span>
            <span>• <strong>Backup &amp; Restore:</strong> Open Profile → Export JSON to save a snapshot, or Restore JSON from Home.</span>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
          <button
            className="btn btn-brand"
            type="button"
            onClick={() => {
              if (profile) {
                setWizardStep(1);
                onStageChange("wizard");
              } else {
                onStageChange("auth");
              }
            }}
          >
            {profile ? "Open Goal Wizard" : "Create Account"}
          </button>
          <button className="btn" type="button" onClick={() => onStageChange("hub")}>
            Go to Gym &amp; Meals Hub
          </button>
        </div>
      </section>
    );
  }

  if (stage === "wizard") {
    if (!profile) {
      return (
        <section className="surface-card panel" style={{ maxWidth: 520, margin: "24px auto" }}>
          <h2 className="panel-title">Log in first to tune your goals</h2>
          <button className="btn btn-brand" type="button" style={{ marginTop: 12 }} onClick={() => onStageChange("auth")}>
            Go to Login
          </button>
        </section>
      );
    }

    const nutrientOptions = profile.nutrient_options?.length ? profile.nutrient_options : DEFAULT_NUTRIENTS;
    const suggestedIngredients = Array.from(
      new Set([...getDietIngredientSuggestions(dietPref), ...selectedIngredients])
    );

    return (
      <form onSubmit={generatePlan} className="surface-card panel" style={{ maxWidth: 720, margin: "16px auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <span className="brand-pill">Step {wizardStep} of 3</span>
            <h2 className="panel-title" style={{ marginTop: 6 }}>
              {wizardStep === 1 && "How much samosa-math are we undoing?"}
              {wizardStep === 2 && "Pick priority nutrients & kitchen ingredients"}
              {wizardStep === 3 && "Lock targets & gym split"}
            </h2>
          </div>
          <button className="btn" type="button" onClick={() => onStageChange("hub")}>Back to Hub</button>
        </div>

        <div className="stepper-dots">
          <div className={wizardStep >= 1 ? "stepper-dot active" : "stepper-dot"} />
          <div className={wizardStep >= 2 ? "stepper-dot active" : "stepper-dot"} />
          <div className={wizardStep >= 3 ? "stepper-dot active" : "stepper-dot"} />
        </div>

        {wizardStep === 1 && (
          <div className="duo-strip">
            <select className="input" value={goalType} onChange={(e) => setGoalType(e.target.value)}>
              <option>Lose Weight &amp; Inches</option>
              <option>Build Lean Muscle</option>
              <option>Gym Consistency &amp; Recomp</option>
            </select>
            <input className="input" value={targetDelta} onChange={(e) => setTargetDelta(e.target.value)} />
            <input className="input" type="number" value={weightKg} onChange={(e) => setWeightKg(Number(e.target.value))} />
          </div>
        )}

        {wizardStep === 2 && (
          <div style={{ display: "grid", gap: 14 }}>
            <div className="duo-strip">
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
            </div>
            <div>
              <strong style={{ fontSize: 13 }}>Priority Nutrients</strong>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {nutrientOptions.map((n) => {
                  const active = priorityNutrients.includes(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      className={active ? "chip-btn is-selected" : "chip-btn"}
                      onClick={() => toggleChip(priorityNutrients, n, setPriorityNutrients)}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <strong style={{ fontSize: 13 }}>
                Ingredients ({dietPref}) — starter suggestions + add any custom item
              </strong>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {suggestedIngredients.map((ing) => {
                  const active = selectedIngredients.includes(ing);
                  return (
                    <button
                      key={ing}
                      type="button"
                      className={active ? "chip-btn is-selected" : "chip-btn"}
                      onClick={() => toggleChip(selectedIngredients, ing, setSelectedIngredients)}
                    >
                      {ing}
                    </button>
                  );
                })}
              </div>
              <div className="custom-ingredient-row">
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 200 }}
                  value={customIngredient}
                  onChange={(e) => setCustomIngredient(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomIngredient();
                    }
                  }}
                  placeholder="Add custom ingredient (e.g. bhindi, avocado, quinoa)"
                />
                <button className="btn" type="button" onClick={addCustomIngredient}>
                  + Add Ingredient
                </button>
              </div>
            </div>
          </div>
        )}

        {wizardStep === 3 && (
          <div className="duo-strip">
            <input className="input" type="number" value={kcalTarget} onChange={(e) => setKcalTarget(Number(e.target.value))} placeholder="Calories" />
            <input className="input" type="number" value={proteinTarget} onChange={(e) => setProteinTarget(Number(e.target.value))} placeholder="Protein g" />
            <input className="input" type="number" value={stepTarget} onChange={(e) => setStepTarget(Number(e.target.value))} placeholder="Steps" />
            <input className="input" type="number" min={1} max={7} value={workoutDays} onChange={(e) => setWorkoutDays(Number(e.target.value))} placeholder="Gym days" />
          </div>
        )}

        {error && <div className="alert-box" style={{ marginTop: 12 }}>{error}</div>}

        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          {wizardStep > 1 && (
            <button className="btn" type="button" onClick={() => setWizardStep((s) => (s - 1) as 1 | 2 | 3)}>Back</button>
          )}
          {wizardStep < 3 ? (
            <button className="btn btn-brand" type="button" onClick={() => setWizardStep((s) => (s + 1) as 1 | 2 | 3)}>Next</button>
          ) : (
            <button className="btn btn-brand" type="submit" disabled={busy}>
              {busy ? "Generating..." : "Save Plan & Enter Hub"}
            </button>
          )}
        </div>
      </form>
    );
  }

  if (stage === "profile") {
    const redeemed = profile?.redeemed_rewards || [];
    return (
      <section className="surface-card panel" style={{ maxWidth: 680, margin: "16px auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <span className="brand-pill">Athlete Dossier</span>
            <h2 className="panel-title" style={{ marginTop: 6 }}>@{profile?.username || "guest"}</h2>
          </div>
          <button className="btn" type="button" onClick={() => onStageChange("hub")}>Back to Hub</button>
        </div>
        <div className="duo-strip">
          <div className="subcard"><strong>Goal</strong><p className="kpi-sub">{profile?.goal_type || "Not set"}</p></div>
          <div className="subcard"><strong>Nutrients</strong><p className="kpi-sub">{(profile?.priority_nutrients || ["High Protein"]).join(", ")}</p></div>
          <div className="subcard"><strong>Burned Today</strong><p className="kpi-sub">{profile?.burned_kcal_today ?? 0} kcal</p></div>
          <div className="subcard"><strong>Streak / XP</strong><p className="kpi-sub">{profile?.streak_days ?? 0}d · {profile?.xp ?? 0} XP</p></div>
        </div>
        {redeemed.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <strong style={{ fontSize: 13 }}>Unlocked Vouchers</strong>
            <div className="duo-strip" style={{ marginTop: 6 }}>
              {redeemed.map((r) => (
                <div key={r.id} className="subcard">
                  <strong>{r.title}</strong>
                  <div className="kpi-sub">Code: <code>{r.code}</code></div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button className="btn btn-brand" type="button" onClick={() => { setWizardStep(1); onStageChange("wizard"); }}>Edit Goals</button>
          <button className="btn" type="button" disabled={!profile} onClick={exportBackup}>Export JSON</button>
          <button className="btn" type="button" onClick={() => onStageChange("guide")}>How to Use</button>
          {profile && (
            <button
              className="btn"
              type="button"
              onClick={() => {
                saveSnapshot(null);
                onStageChange("landing");
                onToast?.("Signed out.", "info");
              }}
            >
              Sign Out
            </button>
          )}
        </div>
      </section>
    );
  }

  if (stage === "hub") {
    void mealsCount;
    void proteinLoggedG;
    void consumedKcalToday;
    void stepsInput;
    void setStepsInput;
    void workoutDoneInput;
    void setWorkoutDoneInput;
    void tab;
    void checkedGroceries;
    void setCheckedGroceries;
    void exerciseName;
    void setExerciseName;
    void durationMin;
    void setDurationMin;
    void caloriesBurned;
    void setCaloriesBurned;
    void unplannedMealName;
    void setUnplannedMealName;
    void unplannedKcal;
    void setUnplannedKcal;
    void nudge;
    void error;
    void submitCheckin;
    void submitWorkoutLog;
    void submitUnplannedMeal;
    void redeemReward;
    void triggerVoiceNudge;
    void FALLBACK_REWARDS;
    return null;
  }

  return null;
};