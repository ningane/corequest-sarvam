// CoreQuest core data model (spec Part 2 §5), plus the few fields the spec's
// features need in order to work across days (plan, rollover dates, undo-safe
// damage bookkeeping). Every addition is marked "CoreQuest addition".

export type LangCode = "en-IN" | "hi-IN" | "te-IN";
export type IndicLang = "hi-IN" | "te-IN";

export type Goal = "get_stronger" | "build_muscle" | "lose_fat" | "stamina" | "mobility_calisthenics";
export type Experience = "beginner" | "returning" | "intermediate" | "experienced";
export type Gear = "full_gym" | "home_dumbbells" | "bodyweight" | "mixed";
export type SessionMinutes = 25 | 45 | 60;
export type Constraint = "short_time" | "joint_friendly" | "desk_posture" | "no_jumping" | "mixed_days";
export type Persona = "gen_z" | "anime_sensei" | "science_bro";
export type Category = "strength" | "hypertrophy" | "cardio_burn" | "mobility_skill";
export type Metric = "reps" | "seconds" | "minutes";
export type MuscleGroup =
  | "chest"
  | "back"
  | "shoulders"
  | "arms"
  | "legs"
  | "glutes"
  | "core"
  | "full_body"
  | "cardio"
  | "mobility";
export type Readiness = "cooked" | "mid" | "locked_in";
export type LocationMode = "gym" | "room";
export type Equipment =
  | "barbell"
  | "dumbbell"
  | "cable"
  | "machine"
  | "kettlebell"
  | "bodyweight"
  | "bench"
  | "pullup_bar"
  | "cardio_machine";

export interface UserProfile {
  language: LangCode;
  goals: Array<Goal | string>; // up to 2, e.g. ["lose_fat", "get_stronger"]
  priorityMuscles: string[]; // drives Boss 2x Weakness (canonical MuscleGroup ids)
  experience: Experience;
  gear: Gear;
  sessionMinutes: SessionMinutes; // scales exercise count & weekly Boss maxHp
  constraints: Array<Constraint | string>;
  trainingDaysPerWeek: number; // kept equal to 7 - freeDays.length
  freeDays: number[]; // 0=Sun ... 6=Sat (protected from decay)
  persona: Persona;
  audioEnabled: boolean;
}

export interface LocalizedExerciseCopy {
  displayName: string;
  starterAdvice: string;
  cues: { setup: string; move: string; avoid: string };
}

export interface ExerciseQuest {
  id: string;
  englishName: string; // canonical name for Shorts URL + Ghost Rival key
  name: string; // display name
  category: Category;
  muscleGroup: string;
  metric: Metric; // lifts, static holds AND cardio finishers
  targetSets: number;
  completedSets: number;
  targetValue: number; // reps count, hold seconds, or cardio minutes
  targetWeightKg?: number;
  restSeconds: number; // auto-tuned: 120s strength, 75s hypertrophy, 45s conditioning
  starterAdvice: string;
  cues: { setup: string; move: string; avoid: string };
  localized?: Partial<Record<IndicLang, LocalizedExerciseCopy>>;
  isCustom?: boolean;
  gymVariant?: ExerciseVariant;
  roomVariant?: ExerciseVariant;
  // CoreQuest additions
  libraryId?: string;
  equipment?: Equipment[];
  jointFriendly?: boolean;
  perHand?: boolean; // targetWeightKg is per dumbbell / per handle
  planWeightKg?: number; // un-scaled target, so soreness scaling never compounds
  loadReduced?: boolean; // true while the -15% recovery load is applied
  isBonus?: boolean; // logged off-plan from the command bar
  preSoreSwap?: ExerciseVariant; // original move, restored when soreness clears
}

export type ExerciseVariant = Omit<ExerciseQuest, "gymVariant" | "roomVariant" | "preSoreSwap">;

export type DamageTag = "NORMAL" | "BURN_DMG" | "ARMOR_RESIST" | "SUPER_EFFECTIVE" | "NEGLECT_BOUNTY";

export interface DamageMultipliers {
  elemental: number;
  momentum: number;
  stamina: number;
  combo: number; // CoreQuest addition (stamina goal combo chain)
  recovery: number; // CoreQuest addition (Recovery Buff)
}

export interface SetLog {
  id: string;
  timestamp: string;
  exercise: string; // canonical englishName
  category: ExerciseQuest["category"];
  muscleGroup: string;
  metric: ExerciseQuest["metric"];
  sets: number;
  value: number;
  weightKg?: number;
  rpe?: number;
  damageDealt: number;
  wasPrCrit: boolean;
  // CoreQuest additions (make EDIT_LAST_SET exact and undo-safe)
  tag?: DamageTag;
  hpApplied?: number; // HP actually removed (damage can overkill the last HP)
  multipliers?: DamageMultipliers;
  prevGhost?: GhostRecord | null;
  questId?: string;
  isBonus?: boolean;
}

export interface MealLog {
  id: string;
  timestamp: string;
  item: string;
  grams?: number;
  estimatedProteinG: number;
  estimatedCalories: number;
  potionType: "lean_stamina" | "power_stamina" | "standard";
}

export interface GhostRecord {
  metric: ExerciseQuest["metric"];
  value: number;
  weightKg?: number;
  date: string;
}

export type WidgetType =
  | "NONE"
  | "AURA_TIMER"
  | "PLATE_MATH"
  | "TIMED_HOLD"
  | "SCHEDULE_EDITOR"
  | "BEGINNER_SETUP"
  | "BATTLE_RECEIPT";

export interface WidgetPayload {
  type: WidgetType;
  data: Record<string, unknown>;
}

export interface TelemetryStep {
  model: string;
  ms: number;
  tokens?: number;
}

export interface SarvamTelemetry {
  modelsUsed: string[]; // e.g. ["sarvam-prism", "sarvam-105b-conversations"]
  latencyMs: number;
  totalTokens: number;
  fastPathUsed: boolean;
  // CoreQuest additions
  llmTokens?: number;
  cachedTokens?: number;
  steps?: TelemetryStep[];
  source?: "sarvam" | "local";
}

// CoreQuest addition: the weekly split that todayExercises is loaded from.
export interface PlanDay {
  title: string;
  focus: string[];
  location?: LocationMode;
  exercises: ExerciseQuest[];
}

export interface WeeklyPlan {
  title: string;
  source: "seed" | "offline" | "sarvam";
  generatedAt: string; // YYYY-MM-DD
  days: Array<PlanDay | null>; // index 0=Sun ... 6=Sat; null = free day
  coachIntro?: string;
}

export type BossId = "burnout_golem" | "sedentary_dragon" | "doomscroll_wraith";

export interface AppState {
  version: 1;
  profile: UserProfile;
  plan: WeeklyPlan;
  session: {
    date: string; // YYYY-MM-DD (local) this session belongs to
    locationMode: LocationMode;
    readiness: Readiness;
    soreMuscles: string[];
    checkedIn: boolean;
    zeroEnergyActive: boolean;
    activeExerciseIndex: number;
    staminaBuffActive: boolean; // +15% dmg from Lean/Power Stamina Potion (+10% standard)
    staminaPotionLabel: string | null;
    staminaPotionType: MealLog["potionType"] | null;
    recoveryBuffActive: boolean;
    momentumGainedToday: number;
    combo: { count: number; lastTs: number };
    todayExercises: ExerciseQuest[];
    /** CoreQuest addition: exercises swapped away today; never offered again until tomorrow. */
    swappedOut?: string[];
  };
  boss: {
    id: BossId;
    name: string;
    level: number;
    maxHp: number;
    currentHp: number;
    weakMuscles: string[]; // derived from profile.priorityMuscles + today's split
    armoredMuscles: string[]; // muscles trained yesterday (0.5x recovery guard)
    neglectedMuscles: string[]; // plan muscles unlogged for 5+ days (1.5x bounty)
    freezeShieldActive: boolean;
    freezeShieldCharges: number;
    weekKey: string;
    startedAt: string; // ISO timestamp; receipts count logs from here
    defeatedAt: string | null;
    isBonus: boolean;
  };
  momentum: {
    score: number; // 0 to 100
    multiplier: number; // 1.0 + (score / 100) * 1.5 -> [1.0x .. 2.5x]
    lastWorkoutDate: string;
    decayCheckedThrough: string;
    muscleLastTrained: Record<string, string>; // muscle -> YYYY-MM-DD
  };
  logs: {
    sets: SetLog[];
    meals: MealLog[];
    ghostRecords: Record<string, GhostRecord>; // normalized englishName -> best set
    customLibrary: ExerciseQuest[];
  };
  ui: {
    coachMessage: string;
    bossTaunt: string | null;
    activeWidget: WidgetPayload | null; // generative UI slot
    lastActionSummary: string | null; // shown in Undo pill
    restTimerEndTs: number | null;
    restTimerTotalSec: number | null;
    lastTelemetry: SarvamTelemetry | null; // "Powered by Sarvam" footer pill
  };
}

// ---- AI controller contract (POST /api/action) ----

export interface AiExercise {
  englishName: string;
  name?: string;
  category?: Category | string;
  muscleGroup?: string;
  metric?: Metric | string;
  targetSets?: number;
  targetValue?: number;
  targetWeightKg?: number | null;
  restSeconds?: number;
  starterAdvice?: string;
  cues?: { setup?: string; move?: string; avoid?: string };
}

export type AiAction =
  | {
      type: "LOG_SET";
      exercise: string;
      category?: string;
      muscleGroup?: string;
      metric?: string;
      sets?: number;
      value?: number;
      weightKg?: number | null;
      rpe?: number | null;
    }
  | { type: "EDIT_LAST_SET"; weightKg?: number | null; value?: number | null; sets?: number | null; rpe?: number | null }
  | { type: "LOG_FOOD"; item: string; grams?: number | null; estimatedProteinG?: number; estimatedCalories?: number }
  | {
      type: "SWAP_ACTIVE_EXERCISE";
      exercise: AiExercise;
      /** CoreQuest addition: English name of the exercise to replace (default: the active one). */
      target?: string;
      /** CoreQuest addition: a photo of the gear the exercise already uses is not a swap request. */
      keepIfSame?: boolean;
      /** CoreQuest addition: U mentioned pain, so a fallback pick must be joint-friendly. */
      jointFriendly?: boolean;
    }
  | { type: "ADD_CUSTOM_EXERCISE"; exercise: AiExercise; saveToLibrary?: boolean }
  | { type: "ACTIVATE_ZERO_ENERGY"; miniQuestExercises?: AiExercise[] }
  | { type: "TOGGLE_LOCATION_MODE"; mode: string; swappedExercises?: AiExercise[] }
  | { type: "SET_SORENESS"; readiness?: string; soreMuscles?: string[] }
  | { type: "UPDATE_SCHEDULE_AND_FOCUS"; freeDays?: number[]; priorityMuscles?: string[] }
  | {
      type: "UPDATE_GOALS_AND_CONSTRAINTS";
      goals?: string[];
      sessionMinutes?: number;
      constraints?: string[];
      updatedTodayExercises?: AiExercise[];
    }
  | { type: "UNDO" }
  | { type: "ASK_COACH" };

export interface ActionResponse {
  coachReply: string;
  bossTaunt: string | null;
  actions: AiAction[];
  spawnWidget: WidgetPayload;
  audioBase64: string | null;
  audioMime?: string | null;
  telemetry: SarvamTelemetry;
  notice?: string | null;
}

// Transient visual effects (never persisted, never part of undo).
export type FxEvent =
  | { kind: "damage"; amount: number; tag: DamageTag; crit: boolean; burn: boolean }
  | { kind: "heal"; amount: number }
  | { kind: "shield"; blockedDays: number }
  | { kind: "momentum"; from: number; to: number }
  | { kind: "potion"; label: string }
  | { kind: "bounty"; muscle: string }
  | { kind: "defeat" };
