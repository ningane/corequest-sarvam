// Built-in exercise library. It powers everything that must work offline:
// the fallback weekly planner, 1-tap Gym/Room swaps, "Machine Taken!" pivots,
// soreness-driven joint-friendly swaps and the Zero-Energy mini quest.
// Copy rules: Starter advice is one plain sentence; cues are always Setup / Move / Avoid.
import type { Category, Equipment, Metric, MuscleGroup } from "./types";
import { ghostKey, nameSimilarity } from "./gameMath";

export type Pattern =
  | "squat"
  | "hinge"
  | "lunge"
  | "glute"
  | "leg_iso"
  | "push_h"
  | "push_incline"
  | "push_v"
  | "fly"
  | "pull_h"
  | "pull_v"
  | "rear_delt"
  | "lateral"
  | "curl"
  | "extension"
  | "core_anti"
  | "core_flex"
  | "hold"
  | "cardio"
  | "power"
  | "mob_hip"
  | "mob_spine"
  | "mob_upper";

export interface LibraryExercise {
  id: string;
  englishName: string;
  category: Category;
  muscleGroup: MuscleGroup;
  pattern: Pattern;
  metric: Metric;
  equipment: Equipment[];
  sets: number;
  value: number;
  /** Starter load by experience: [beginner, returning, intermediate, experienced]. */
  starterKg?: [number, number, number, number];
  perHand?: boolean;
  jointFriendly: boolean;
  highImpact?: boolean;
  /** Usable with zero equipment in a room. */
  room: boolean;
  roomAltId?: string;
  advice: string;
  cues: { setup: string; move: string; avoid: string };
}

export const LIBRARY: LibraryExercise[] = [
  // ---------------- Legs & glutes ----------------
  {
    id: "barbell_back_squat", englishName: "Barbell Back Squat", category: "strength", muscleGroup: "legs",
    pattern: "squat", metric: "reps", equipment: ["barbell"], sets: 3, value: 5, starterKg: [20, 30, 50, 80],
    jointFriendly: false, room: false, roomAltId: "bodyweight_squat",
    advice: "Start with the empty 20 kg bar and add 2.5–5 kg per set while reps stay crisp.",
    cues: { setup: "Bar on upper back, feet shoulder-width.", move: "Sit down between your hips, drive up.", avoid: "Knees caving in or heels lifting." },
  },
  {
    id: "goblet_squat", englishName: "Goblet Squat", category: "hypertrophy", muscleGroup: "legs",
    pattern: "squat", metric: "reps", equipment: ["dumbbell", "kettlebell"], sets: 3, value: 10, starterKg: [8, 10, 16, 24],
    jointFriendly: true, room: false, roomAltId: "bodyweight_squat",
    advice: "Hold one 8–12 kg dumbbell at your chest; if rep 10 is easy, go heavier next set.",
    cues: { setup: "Dumbbell at chest, elbows tucked.", move: "Squat deep, chest tall, push the floor away.", avoid: "Rounding your back at the bottom." },
  },
  {
    id: "leg_press", englishName: "Leg Press", category: "hypertrophy", muscleGroup: "legs",
    pattern: "squat", metric: "reps", equipment: ["machine"], sets: 3, value: 12, starterKg: [40, 50, 80, 120],
    jointFriendly: true, room: false, roomAltId: "bodyweight_squat",
    advice: "Start around 40–60 kg on the sled and keep 2 reps in the tank.",
    cues: { setup: "Feet mid-platform, lower back flat on the pad.", move: "Lower to 90° knees, press through heels.", avoid: "Locking your knees at the top." },
  },
  {
    id: "bodyweight_squat", englishName: "Bodyweight Squat", category: "hypertrophy", muscleGroup: "legs",
    pattern: "squat", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 15,
    jointFriendly: true, room: true,
    advice: "No weight needed — a slow 3-second lowering makes all 15 reps count.",
    cues: { setup: "Feet shoulder-width, arms forward for balance.", move: "Sit back and down, then stand tall.", avoid: "Knees collapsing inward." },
  },
  {
    id: "db_romanian_deadlift", englishName: "Dumbbell Romanian Deadlift", category: "strength", muscleGroup: "glutes",
    pattern: "hinge", metric: "reps", equipment: ["dumbbell"], sets: 3, value: 8, starterKg: [6, 8, 15, 22.5], perHand: true,
    jointFriendly: false, room: false, roomAltId: "single_leg_rdl",
    advice: "Start with 6–10 kg per hand and feel the hamstring stretch before adding weight.",
    cues: { setup: "Soft knees, dumbbells against your thighs.", move: "Push hips back, slide weights down your shins.", avoid: "Rounding your lower back." },
  },
  {
    id: "single_leg_rdl", englishName: "Single-Leg Romanian Deadlift", category: "hypertrophy", muscleGroup: "glutes",
    pattern: "hinge", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 8,
    jointFriendly: true, room: true,
    advice: "Bodyweight only; touch a wall lightly for balance until it feels steady.",
    cues: { setup: "Stand on one leg, slight knee bend.", move: "Hinge forward, free leg reaches back.", avoid: "Twisting your hips open." },
  },
  {
    id: "barbell_deadlift", englishName: "Barbell Deadlift", category: "strength", muscleGroup: "back",
    pattern: "hinge", metric: "reps", equipment: ["barbell"], sets: 3, value: 5, starterKg: [30, 40, 70, 110],
    jointFriendly: false, room: false, roomAltId: "superman_hold",
    advice: "Learn it with 30–40 kg first — every rep should look identical.",
    cues: { setup: "Mid-foot under the bar, shins close, flat back.", move: "Push the floor away and stand tall.", avoid: "Jerking the bar or rounding your back." },
  },
  {
    id: "hip_thrust", englishName: "Barbell Hip Thrust", category: "hypertrophy", muscleGroup: "glutes",
    pattern: "glute", metric: "reps", equipment: ["barbell", "bench"], sets: 3, value: 10, starterKg: [20, 30, 60, 100],
    jointFriendly: true, room: false, roomAltId: "glute_bridge",
    advice: "Start with the empty bar on a pad and pause 1 second at the top.",
    cues: { setup: "Upper back on the bench edge, bar over hips.", move: "Drive hips up until your body is a flat line.", avoid: "Arching your lower back at the top." },
  },
  {
    id: "glute_bridge", englishName: "Glute Bridge", category: "hypertrophy", muscleGroup: "glutes",
    pattern: "glute", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 15,
    jointFriendly: true, room: true,
    advice: "Bodyweight only; squeeze your glutes hard for 2 seconds at the top.",
    cues: { setup: "Lie on your back, feet flat, knees bent.", move: "Drive through heels and lift hips high.", avoid: "Pushing with your lower back." },
  },
  {
    id: "db_walking_lunge", englishName: "Dumbbell Walking Lunge", category: "hypertrophy", muscleGroup: "legs",
    pattern: "lunge", metric: "reps", equipment: ["dumbbell"], sets: 3, value: 10, starterKg: [4, 6, 10, 16], perHand: true,
    jointFriendly: false, room: false, roomAltId: "reverse_lunge",
    advice: "Start with 4–8 kg per hand, 10 steps per leg — balance first, load later.",
    cues: { setup: "Dumbbells at your sides, tall posture.", move: "Long step, back knee drops toward the floor.", avoid: "Front knee wobbling inward." },
  },
  {
    id: "reverse_lunge", englishName: "Reverse Lunge", category: "hypertrophy", muscleGroup: "legs",
    pattern: "lunge", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 10,
    jointFriendly: true, room: true,
    advice: "Bodyweight; stepping back is easier on the knees than forward lunges.",
    cues: { setup: "Stand tall, hands on hips.", move: "Step back and lower until both knees are ~90°.", avoid: "Slamming the back knee into the floor." },
  },
  {
    id: "bulgarian_split_squat", englishName: "Bulgarian Split Squat", category: "hypertrophy", muscleGroup: "glutes",
    pattern: "lunge", metric: "reps", equipment: ["dumbbell", "bench"], sets: 3, value: 8, starterKg: [0, 4, 8, 14], perHand: true,
    jointFriendly: false, room: false, roomAltId: "reverse_lunge",
    advice: "Master it with bodyweight first, then hold 4–8 kg per hand.",
    cues: { setup: "Rear foot on the bench, front foot far forward.", move: "Drop straight down, drive through the front heel.", avoid: "Pushing off the back foot." },
  },
  {
    id: "seated_leg_curl", englishName: "Seated Leg Curl", category: "hypertrophy", muscleGroup: "legs",
    pattern: "leg_iso", metric: "reps", equipment: ["machine"], sets: 3, value: 12, starterKg: [15, 20, 30, 45],
    jointFriendly: true, room: false, roomAltId: "glute_bridge",
    advice: "Start light around 15–25 kg and control the return on every rep.",
    cues: { setup: "Knees in line with the machine pivot.", move: "Curl heels down and back, squeeze hamstrings.", avoid: "Lifting your hips off the seat." },
  },
  {
    id: "cable_pull_through", englishName: "Cable Pull-Through", category: "hypertrophy", muscleGroup: "glutes",
    pattern: "hinge", metric: "reps", equipment: ["cable"], sets: 3, value: 12, starterKg: [10, 15, 25, 35],
    jointFriendly: true, room: false, roomAltId: "glute_bridge",
    advice: "Start with 10–20 kg on the stack — it's a hip hinge, not a squat.",
    cues: { setup: "Face away from the cable, rope between your legs.", move: "Hips back, then snap hips forward.", avoid: "Pulling with your arms." },
  },
  {
    id: "step_up", englishName: "Step-Up", category: "hypertrophy", muscleGroup: "glutes",
    pattern: "lunge", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 10,
    jointFriendly: true, room: true,
    advice: "Use a stair or sturdy box at knee height; add dumbbells only when steady.",
    cues: { setup: "Whole foot on the step.", move: "Drive through the top heel to stand.", avoid: "Pushing off the bottom foot." },
  },
  // ---------------- Chest ----------------
  {
    id: "barbell_bench_press", englishName: "Barbell Bench Press", category: "strength", muscleGroup: "chest",
    pattern: "push_h", metric: "reps", equipment: ["barbell", "bench"], sets: 3, value: 5, starterKg: [20, 30, 50, 80],
    jointFriendly: false, room: false, roomAltId: "push_up",
    advice: "Start with the empty 20 kg bar and add 2.5 kg per side while reps stay smooth.",
    cues: { setup: "Eyes under the bar, shoulder blades pinched.", move: "Lower to mid-chest, press up and slightly back.", avoid: "Bouncing the bar off your chest." },
  },
  {
    id: "incline_db_press", englishName: "Incline Dumbbell Press", category: "hypertrophy", muscleGroup: "chest",
    pattern: "push_incline", metric: "reps", equipment: ["dumbbell", "bench"], sets: 3, value: 10, starterKg: [5, 7.5, 15, 22.5], perHand: true,
    jointFriendly: false, room: false, roomAltId: "feet_elevated_push_up",
    advice: "Start 5–7.5 kg per hand. If rep 10 feels easy, bump up next set.",
    cues: { setup: "Bench at 30°, feet planted.", move: "Slow lower to the upper chest, then press.", avoid: "Flared elbows." },
  },
  {
    id: "low_to_high_cable_fly", englishName: "Low-to-High Cable Fly", category: "hypertrophy", muscleGroup: "chest",
    pattern: "fly", metric: "reps", equipment: ["cable"], sets: 3, value: 12, starterKg: [5, 5, 10, 15], perHand: true,
    jointFriendly: true, room: false, roomAltId: "feet_elevated_push_up",
    advice: "Start at pin 2–3 (about 5–10 kg per side) and keep your elbows soft.",
    cues: { setup: "Pulleys at the bottom, one step forward.", move: "Sweep the handles up to upper-chest height.", avoid: "Shrugging your shoulders toward your ears." },
  },
  {
    id: "machine_chest_press", englishName: "Machine Chest Press", category: "hypertrophy", muscleGroup: "chest",
    pattern: "push_h", metric: "reps", equipment: ["machine"], sets: 3, value: 10, starterKg: [15, 20, 35, 55],
    jointFriendly: true, room: false, roomAltId: "push_up",
    advice: "Start around 15–25 kg; the machine guides the path so focus on the squeeze.",
    cues: { setup: "Handles at mid-chest height, back on the pad.", move: "Press out, pause, return slowly.", avoid: "Shoulders rolling forward off the pad." },
  },
  {
    id: "push_up", englishName: "Push-Up", category: "hypertrophy", muscleGroup: "chest",
    pattern: "push_h", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 10,
    jointFriendly: true, room: true,
    advice: "Can't do 10 yet? Put your hands on a bench or wall and progress to the floor.",
    cues: { setup: "Hands under shoulders, body in one line.", move: "Lower your chest to fist height, push away.", avoid: "Hips sagging toward the floor." },
  },
  {
    id: "feet_elevated_push_up", englishName: "Feet-Elevated Push-Up", category: "hypertrophy", muscleGroup: "chest",
    pattern: "push_incline", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 8,
    jointFriendly: false, room: true, roomAltId: "push_up",
    advice: "Feet on a bed or chair for upper chest; too hard means regular push-ups.",
    cues: { setup: "Feet on a sturdy surface, hands a bit wide.", move: "Lower your upper chest between your hands.", avoid: "Craning your neck forward." },
  },
  {
    id: "db_floor_press", englishName: "Dumbbell Floor Press", category: "hypertrophy", muscleGroup: "chest",
    pattern: "push_h", metric: "reps", equipment: ["dumbbell"], sets: 3, value: 10, starterKg: [5, 7.5, 14, 20], perHand: true,
    jointFriendly: true, room: false, roomAltId: "push_up",
    advice: "Great for cranky shoulders — start with 5–8 kg per hand.",
    cues: { setup: "Lie on the floor, knees bent, weights over chest.", move: "Lower until upper arms touch the floor, press.", avoid: "Dropping your elbows hard on the floor." },
  },
  // ---------------- Back ----------------
  {
    id: "lat_pulldown", englishName: "Lat Pulldown", category: "hypertrophy", muscleGroup: "back",
    pattern: "pull_v", metric: "reps", equipment: ["cable", "machine"], sets: 3, value: 10, starterKg: [20, 25, 40, 55],
    jointFriendly: true, room: false, roomAltId: "prone_ytw",
    advice: "Start around 20–30 kg and pull with your elbows, not your hands.",
    cues: { setup: "Thighs locked under the pads, wide grip.", move: "Pull the bar to your upper chest, elbows down.", avoid: "Leaning way back to swing it." },
  },
  {
    id: "cable_seated_row", englishName: "Cable Seated Row", category: "hypertrophy", muscleGroup: "back",
    pattern: "pull_h", metric: "reps", equipment: ["cable"], sets: 3, value: 12, starterKg: [20, 25, 40, 55],
    jointFriendly: true, room: false, roomAltId: "prone_ytw",
    advice: "Start around 20–30 kg and squeeze your shoulder blades for 1 second.",
    cues: { setup: "Chest tall, slight knee bend, neutral grip.", move: "Pull the handle to your belly, elbows back.", avoid: "Rocking your torso to move the weight." },
  },
  {
    id: "one_arm_db_row", englishName: "One-Arm Dumbbell Row", category: "hypertrophy", muscleGroup: "back",
    pattern: "pull_h", metric: "reps", equipment: ["dumbbell", "bench"], sets: 3, value: 10, starterKg: [8, 10, 20, 30],
    jointFriendly: true, room: false, roomAltId: "prone_ytw",
    advice: "Start with 8–12 kg and pull toward your hip, not your armpit.",
    cues: { setup: "Hand and knee on the bench, flat back.", move: "Row the dumbbell to your hip, elbow close.", avoid: "Twisting your torso open." },
  },
  {
    id: "pull_up", englishName: "Pull-Up", category: "strength", muscleGroup: "back",
    pattern: "pull_v", metric: "reps", equipment: ["pullup_bar"], sets: 3, value: 5,
    jointFriendly: false, room: false, roomAltId: "prone_ytw",
    advice: "Can't do 5? Use a band or the assisted machine, or slow 5-second negatives.",
    cues: { setup: "Hands just outside shoulders, full hang.", move: "Pull your chest to the bar, elbows to ribs.", avoid: "Kipping or half reps." },
  },
  {
    id: "assisted_pull_up", englishName: "Assisted Pull-Up Machine", category: "hypertrophy", muscleGroup: "back",
    pattern: "pull_v", metric: "reps", equipment: ["machine"], sets: 3, value: 8,
    jointFriendly: true, room: false, roomAltId: "prone_ytw",
    advice: "Pick assistance so 8 reps feel hard but clean, then use less over time.",
    cues: { setup: "Knees on the pad, grip just past shoulders.", move: "Pull until your chin clears the bar.", avoid: "Dropping fast on the way down." },
  },
  {
    id: "superman_hold", englishName: "Superman Hold", category: "mobility_skill", muscleGroup: "back",
    pattern: "hold", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 30,
    jointFriendly: true, room: true,
    advice: "Bodyweight only; lift gently — this is about posture, not height.",
    cues: { setup: "Lie face down, arms stretched forward.", move: "Lift arms and legs a few inches and hold.", avoid: "Cranking your neck up." },
  },
  {
    id: "prone_ytw", englishName: "Prone Y-T-W Raise", category: "hypertrophy", muscleGroup: "back",
    pattern: "rear_delt", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 8,
    jointFriendly: true, room: true,
    advice: "No weight needed; slow, controlled letters fix desk-hunch posture.",
    cues: { setup: "Face down, forehead on a towel.", move: "Raise your arms in a Y, then T, then W.", avoid: "Shrugging your shoulders up." },
  },
  {
    id: "cable_face_pull", englishName: "Cable Face Pull", category: "hypertrophy", muscleGroup: "shoulders",
    pattern: "rear_delt", metric: "reps", equipment: ["cable"], sets: 3, value: 15, starterKg: [10, 10, 15, 25],
    jointFriendly: true, room: false, roomAltId: "prone_ytw",
    advice: "Go light with 10–15 kg on the rope — think posture, not ego.",
    cues: { setup: "Rope at face height, thumbs toward you.", move: "Pull to your forehead, elbows high and wide.", avoid: "Leaning back to cheat the pull." },
  },
  // ---------------- Shoulders ----------------
  {
    id: "db_shoulder_press", englishName: "Seated Dumbbell Shoulder Press", category: "hypertrophy", muscleGroup: "shoulders",
    pattern: "push_v", metric: "reps", equipment: ["dumbbell", "bench"], sets: 3, value: 10, starterKg: [4, 6, 12, 18], perHand: true,
    jointFriendly: false, room: false, roomAltId: "pike_push_up",
    advice: "Start 4–8 kg per hand and press up, not forward.",
    cues: { setup: "Back on an upright bench, weights at ear level.", move: "Press overhead until your arms are straight.", avoid: "Arching your lower back off the pad." },
  },
  {
    id: "db_lateral_raise", englishName: "Dumbbell Lateral Raise", category: "hypertrophy", muscleGroup: "shoulders",
    pattern: "lateral", metric: "reps", equipment: ["dumbbell"], sets: 3, value: 12, starterKg: [2.5, 3, 6, 10], perHand: true,
    jointFriendly: true, room: false, roomAltId: "pike_push_up",
    advice: "Go lighter than you think: 2.5–5 kg per hand.",
    cues: { setup: "Slight forward lean, soft elbows.", move: "Raise your arms out to shoulder height.", avoid: "Swinging or shrugging the weight up." },
  },
  {
    id: "machine_shoulder_press", englishName: "Machine Shoulder Press", category: "hypertrophy", muscleGroup: "shoulders",
    pattern: "push_v", metric: "reps", equipment: ["machine"], sets: 3, value: 10, starterKg: [10, 15, 25, 40],
    jointFriendly: true, room: false, roomAltId: "pike_push_up",
    advice: "Start around 10–20 kg — a smooth, guided path that's easy on shoulders.",
    cues: { setup: "Handles at shoulder height, back flat on the pad.", move: "Press up and stop just before lockout.", avoid: "Shrugging as you press." },
  },
  {
    id: "pike_push_up", englishName: "Pike Push-Up", category: "hypertrophy", muscleGroup: "shoulders",
    pattern: "push_v", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 8,
    jointFriendly: false, room: true,
    advice: "Hips high like an upside-down V; if it's too hard, do fewer, slower reps.",
    cues: { setup: "Hands shoulder-width, hips piked high.", move: "Lower your head between your hands, press back up.", avoid: "Letting your elbows flare wide." },
  },
  // ---------------- Arms ----------------
  {
    id: "db_biceps_curl", englishName: "Dumbbell Biceps Curl", category: "hypertrophy", muscleGroup: "arms",
    pattern: "curl", metric: "reps", equipment: ["dumbbell"], sets: 3, value: 12, starterKg: [4, 5, 10, 14], perHand: true,
    jointFriendly: true, room: false, roomAltId: "towel_iso_curl",
    advice: "Start 4–8 kg per hand — strict reps with no swinging grow arms.",
    cues: { setup: "Elbows pinned to your sides.", move: "Curl up, squeeze, lower for 2 seconds.", avoid: "Swinging your torso." },
  },
  {
    id: "cable_triceps_pushdown", englishName: "Cable Triceps Pushdown", category: "hypertrophy", muscleGroup: "arms",
    pattern: "extension", metric: "reps", equipment: ["cable"], sets: 3, value: 12, starterKg: [10, 15, 20, 30],
    jointFriendly: true, room: false, roomAltId: "close_grip_push_up",
    advice: "Start around 10–20 kg; only your forearms should move.",
    cues: { setup: "Elbows tucked at your sides, slight lean.", move: "Push down until your arms are straight.", avoid: "Elbows drifting forward." },
  },
  {
    id: "close_grip_push_up", englishName: "Close-Grip Push-Up", category: "hypertrophy", muscleGroup: "arms",
    pattern: "extension", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 10,
    jointFriendly: false, room: true,
    advice: "Drop to your knees if needed; elbows brush your ribs.",
    cues: { setup: "Hands under your chest, narrower than shoulders.", move: "Lower with elbows tight, press up.", avoid: "Elbows flaring out." },
  },
  {
    id: "towel_iso_curl", englishName: "Towel Isometric Curl", category: "hypertrophy", muscleGroup: "arms",
    pattern: "curl", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 20,
    jointFriendly: true, room: true,
    advice: "Step on a towel and curl up hard against it for 20 seconds.",
    cues: { setup: "Stand on the towel's middle, hold both ends.", move: "Curl up hard against your foot and hold.", avoid: "Holding your breath." },
  },
  // ---------------- Core ----------------
  {
    id: "plank", englishName: "Plank", category: "mobility_skill", muscleGroup: "core",
    pattern: "hold", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 45,
    jointFriendly: true, room: true,
    advice: "Start with 20–45 seconds — quality beats long, sloppy holds.",
    cues: { setup: "Forearms under shoulders, body straight.", move: "Squeeze glutes and brace like a punch is coming.", avoid: "Hips sagging or piking up." },
  },
  {
    id: "dead_bug", englishName: "Dead Bug", category: "mobility_skill", muscleGroup: "core",
    pattern: "core_anti", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 10,
    jointFriendly: true, room: true,
    advice: "Slow is the point: 3 seconds out, 3 seconds back.",
    cues: { setup: "On your back, arms up, knees over hips.", move: "Lower the opposite arm and leg, back flat.", avoid: "Lower back lifting off the floor." },
  },
  {
    id: "l_sit_hold", englishName: "L-Sit Hold", category: "mobility_skill", muscleGroup: "core",
    pattern: "hold", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 20,
    jointFriendly: false, room: true,
    advice: "Start tucked on the floor or between two sturdy chairs — 10–20 s is a win.",
    cues: { setup: "Hands beside hips, arms locked straight.", move: "Press down, lift your legs, hold.", avoid: "Shrugging your shoulders up." },
  },
  {
    id: "hanging_knee_raise", englishName: "Hanging Knee Raise", category: "hypertrophy", muscleGroup: "core",
    pattern: "core_flex", metric: "reps", equipment: ["pullup_bar"], sets: 3, value: 10,
    jointFriendly: false, room: false, roomAltId: "dead_bug",
    advice: "Control the swing: knees to chest, lower for 2 seconds.",
    cues: { setup: "Dead hang, shoulders active.", move: "Curl your knees up toward your chest.", avoid: "Swinging for momentum." },
  },
  {
    id: "pallof_press", englishName: "Pallof Press", category: "hypertrophy", muscleGroup: "core",
    pattern: "core_anti", metric: "reps", equipment: ["cable"], sets: 3, value: 10, starterKg: [5, 5, 10, 15],
    jointFriendly: true, room: false, roomAltId: "dead_bug",
    advice: "Go light with 5–10 kg — the win is not rotating.",
    cues: { setup: "Side-on to the cable, handle at chest.", move: "Press straight out, hold 2 seconds, return.", avoid: "Letting the cable twist you." },
  },
  {
    id: "side_plank", englishName: "Side Plank", category: "mobility_skill", muscleGroup: "core",
    pattern: "hold", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 30,
    jointFriendly: true, room: true,
    advice: "Hold 20–30 seconds per side; drop to your knees to make it easier.",
    cues: { setup: "Elbow under shoulder, feet stacked.", move: "Lift hips into a straight line and hold.", avoid: "Hips dropping toward the floor." },
  },
  {
    id: "hollow_body_hold", englishName: "Hollow Body Hold", category: "mobility_skill", muscleGroup: "core",
    pattern: "hold", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 20,
    jointFriendly: true, room: true,
    advice: "Bend your knees to make it easier; your lower back stays glued down.",
    cues: { setup: "Lie on your back, arms overhead.", move: "Lift shoulders and legs into a banana shape.", avoid: "Lower back arching off the floor." },
  },
  // ---------------- Cardio & conditioning ----------------
  {
    id: "incline_treadmill_walk", englishName: "Incline Treadmill Walk", category: "cardio_burn", muscleGroup: "cardio",
    pattern: "cardio", metric: "minutes", equipment: ["cardio_machine"], sets: 1, value: 10,
    jointFriendly: true, room: false, roomAltId: "high_knee_march",
    advice: "Try 8–12% incline at 4.5–5.5 km/h; you should be able to talk in short sentences.",
    cues: { setup: "Set the incline first, then the speed.", move: "Tall posture, natural arm swing.", avoid: "Holding the handrails." },
  },
  {
    id: "stationary_bike", englishName: "Stationary Bike Intervals", category: "cardio_burn", muscleGroup: "cardio",
    pattern: "cardio", metric: "minutes", equipment: ["cardio_machine"], sets: 1, value: 10,
    jointFriendly: true, room: false, roomAltId: "high_knee_march",
    advice: "Go 30 s hard, 60 s easy, and repeat — low impact, high burn.",
    cues: { setup: "Seat at hip height, slight knee bend at the bottom.", move: "Push and pull through the full circle.", avoid: "Bouncing in the saddle." },
  },
  {
    id: "rowing_machine", englishName: "Rowing Machine", category: "cardio_burn", muscleGroup: "cardio",
    pattern: "cardio", metric: "minutes", equipment: ["cardio_machine"], sets: 1, value: 10,
    jointFriendly: false, room: false, roomAltId: "shadow_boxing",
    advice: "Start at an easy pace: legs, then body, then arms.",
    cues: { setup: "Feet strapped, damper around 4–5.", move: "Push with legs, lean back, pull to ribs.", avoid: "Pulling with your arms first." },
  },
  {
    id: "jumping_jacks", englishName: "Jumping Jacks", category: "cardio_burn", muscleGroup: "cardio",
    pattern: "cardio", metric: "minutes", equipment: ["bodyweight"], sets: 1, value: 5,
    jointFriendly: false, highImpact: true, room: true, roomAltId: "high_knee_march",
    advice: "Land softly, and switch to step-jacks if your knees complain.",
    cues: { setup: "Feet together, arms at your sides.", move: "Jump feet wide, arms overhead, and back.", avoid: "Landing flat-footed and stiff." },
  },
  {
    id: "high_knee_march", englishName: "High-Knee March", category: "cardio_burn", muscleGroup: "cardio",
    pattern: "cardio", metric: "minutes", equipment: ["bodyweight"], sets: 1, value: 8,
    jointFriendly: true, room: true,
    advice: "No jumping needed — pump your arms and drive knees to hip height.",
    cues: { setup: "Stand tall, core braced.", move: "March fast, knees up, arms pumping.", avoid: "Leaning back as you tire." },
  },
  {
    id: "shadow_boxing", englishName: "Shadow Boxing", category: "cardio_burn", muscleGroup: "cardio",
    pattern: "cardio", metric: "minutes", equipment: ["bodyweight"], sets: 1, value: 8,
    jointFriendly: true, room: true,
    advice: "Stay light on your feet with simple 1-2 combos and hands up.",
    cues: { setup: "Staggered stance, fists at cheeks.", move: "Jab, cross, hook — rotate your hips.", avoid: "Locking your elbows on punches." },
  },
  {
    id: "kettlebell_swing", englishName: "Kettlebell Swing", category: "cardio_burn", muscleGroup: "full_body",
    pattern: "power", metric: "reps", equipment: ["kettlebell"], sets: 3, value: 15, starterKg: [8, 12, 16, 24],
    jointFriendly: false, room: false, roomAltId: "glute_bridge",
    advice: "Start with 8–12 kg — it's a hip snap, not an arm raise.",
    cues: { setup: "Bell a foot in front, hinge and grab it.", move: "Hike back, snap hips, float it to chest height.", avoid: "Squatting it or lifting with your arms." },
  },
  {
    id: "burpee", englishName: "Burpee", category: "cardio_burn", muscleGroup: "full_body",
    pattern: "power", metric: "reps", equipment: ["bodyweight"], sets: 3, value: 10,
    jointFriendly: false, highImpact: true, room: true, roomAltId: "high_knee_march",
    advice: "Step back instead of jumping if you need to — smooth beats fast.",
    cues: { setup: "Stand tall, feet hip-width.", move: "Squat, plank, push-up, jump up.", avoid: "Sagging hips in the plank." },
  },
  {
    id: "mountain_climber", englishName: "Mountain Climbers", category: "cardio_burn", muscleGroup: "core",
    pattern: "cardio", metric: "seconds", equipment: ["bodyweight"], sets: 3, value: 30,
    jointFriendly: false, room: true, roomAltId: "dead_bug",
    advice: "Go 30 seconds on, and slow down to keep your hips level.",
    cues: { setup: "High plank, hands under shoulders.", move: "Drive your knees to your chest one at a time.", avoid: "Hips bouncing up high." },
  },
  // ---------------- Mobility & skills ----------------
  {
    id: "cat_cow", englishName: "Cat-Cow Flow", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_spine", metric: "seconds", equipment: ["bodyweight"], sets: 1, value: 60,
    jointFriendly: true, room: true,
    advice: "Move with your breath — 60 seconds wakes up a stiff back.",
    cues: { setup: "Hands under shoulders, knees under hips.", move: "Round up on the exhale, dip down on the inhale.", avoid: "Rushing — slow breaths only." },
  },
  {
    id: "hip_90_90", englishName: "90/90 Hip Switch", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_hip", metric: "reps", equipment: ["bodyweight"], sets: 2, value: 8,
    jointFriendly: true, room: true,
    advice: "Use your hands for support at first — smooth beats deep.",
    cues: { setup: "Sit with both knees bent at 90°.", move: "Rotate your knees side to side, chest tall.", avoid: "Forcing the range." },
  },
  {
    id: "worlds_greatest_stretch", englishName: "World's Greatest Stretch", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_hip", metric: "reps", equipment: ["bodyweight"], sets: 2, value: 5,
    jointFriendly: true, room: true,
    advice: "Do 5 slow reps per side as a full-body warm-up.",
    cues: { setup: "Long lunge, hands on the floor.", move: "Elbow to instep, then rotate your arm to the sky.", avoid: "Letting the back knee crash down." },
  },
  {
    id: "doorway_pec_stretch", englishName: "Doorway Pec Stretch", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_upper", metric: "seconds", equipment: ["bodyweight"], sets: 2, value: 30,
    jointFriendly: true, room: true,
    advice: "30 seconds per side undoes hours of laptop hunch.",
    cues: { setup: "Forearm on the door frame, elbow at shoulder height.", move: "Step through gently until your chest stretches.", avoid: "Pushing into shoulder pain." },
  },
  {
    id: "open_book", englishName: "Open Book T-Spine Rotation", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_spine", metric: "reps", equipment: ["bodyweight"], sets: 2, value: 8,
    jointFriendly: true, room: true,
    advice: "Do 8 slow reps per side and follow your hand with your eyes.",
    cues: { setup: "Lie on your side, knees bent, arms stacked.", move: "Open the top arm and rotate your chest up.", avoid: "Letting your knees separate." },
  },
  {
    id: "deep_squat_hold", englishName: "Deep Squat Hold", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_hip", metric: "seconds", equipment: ["bodyweight"], sets: 2, value: 30,
    jointFriendly: true, room: true,
    advice: "Hold a door frame for balance, then breathe and sink.",
    cues: { setup: "Feet a bit wider than hips, toes out.", move: "Sink low, elbows pushing your knees out.", avoid: "Heels lifting off the floor." },
  },
  {
    id: "towel_pass_through", englishName: "Towel Shoulder Pass-Through", category: "mobility_skill", muscleGroup: "mobility",
    pattern: "mob_upper", metric: "reps", equipment: ["bodyweight"], sets: 2, value: 10,
    jointFriendly: true, room: true,
    advice: "Hold a towel wide, and widen your grip if anything pinches.",
    cues: { setup: "Wide grip on a towel, arms straight.", move: "Arc the towel over your head and behind you.", avoid: "Bending your elbows to force it." },
  },
];

export const LIB_BY_ID: Record<string, LibraryExercise> = Object.fromEntries(LIBRARY.map((e) => [e.id, e]));

const LIB_BY_KEY: Record<string, LibraryExercise> = Object.fromEntries(LIBRARY.map((e) => [ghostKey(e.englishName), e]));

/** Gym-floor slang -> library ids (used by the offline command parser). */
export const SLANG: Array<[string, string]> = [
  ["incline db press", "incline_db_press"],
  ["incline dumbbell press", "incline_db_press"],
  ["incline db", "incline_db_press"],
  ["incline press", "incline_db_press"],
  ["incline walk", "incline_treadmill_walk"],
  ["treadmill", "incline_treadmill_walk"],
  ["walk", "incline_treadmill_walk"],
  ["bench press", "barbell_bench_press"],
  ["bench", "barbell_bench_press"],
  ["back squat", "barbell_back_squat"],
  ["goblet", "goblet_squat"],
  ["leg press", "leg_press"],
  ["squat", "barbell_back_squat"],
  ["rdl", "db_romanian_deadlift"],
  ["romanian deadlift", "db_romanian_deadlift"],
  ["deadlift", "barbell_deadlift"],
  ["hip thrust", "hip_thrust"],
  ["glute bridge", "glute_bridge"],
  ["bridge", "glute_bridge"],
  ["bulgarian", "bulgarian_split_squat"],
  ["split squat", "bulgarian_split_squat"],
  ["lunge", "db_walking_lunge"],
  ["leg curl", "seated_leg_curl"],
  ["pull through", "cable_pull_through"],
  ["step up", "step_up"],
  ["cable fly", "low_to_high_cable_fly"],
  ["fly", "low_to_high_cable_fly"],
  ["chest press", "machine_chest_press"],
  ["floor press", "db_floor_press"],
  ["push up", "push_up"],
  ["pushup", "push_up"],
  ["pulldown", "lat_pulldown"],
  ["lat pull", "lat_pulldown"],
  ["seated row", "cable_seated_row"],
  ["cable row", "cable_seated_row"],
  ["db row", "one_arm_db_row"],
  ["dumbbell row", "one_arm_db_row"],
  ["row", "cable_seated_row"],
  ["pull up", "pull_up"],
  ["pullup", "pull_up"],
  ["chin up", "pull_up"],
  ["face pull", "cable_face_pull"],
  ["shoulder press", "db_shoulder_press"],
  ["ohp", "db_shoulder_press"],
  ["lateral raise", "db_lateral_raise"],
  ["lateral", "db_lateral_raise"],
  ["pike", "pike_push_up"],
  ["curl", "db_biceps_curl"],
  ["pushdown", "cable_triceps_pushdown"],
  ["tricep", "cable_triceps_pushdown"],
  ["plank", "plank"],
  ["side plank", "side_plank"],
  ["dead bug", "dead_bug"],
  ["l sit", "l_sit_hold"],
  ["lsit", "l_sit_hold"],
  ["hollow", "hollow_body_hold"],
  ["knee raise", "hanging_knee_raise"],
  ["pallof", "pallof_press"],
  ["superman", "superman_hold"],
  ["bike", "stationary_bike"],
  ["cycle", "stationary_bike"],
  ["cycling", "stationary_bike"],
  ["rower", "rowing_machine"],
  ["rowing", "rowing_machine"],
  ["jumping jack", "jumping_jacks"],
  ["march", "high_knee_march"],
  ["shadow box", "shadow_boxing"],
  ["boxing", "shadow_boxing"],
  ["swing", "kettlebell_swing"],
  ["burpee", "burpee"],
  ["mountain climber", "mountain_climber"],
  ["cat cow", "cat_cow"],
  ["90 90", "hip_90_90"],
  ["worlds greatest", "worlds_greatest_stretch"],
  ["doorway", "doorway_pec_stretch"],
  ["open book", "open_book"],
  ["deep squat", "deep_squat_hold"],
  ["pass through", "towel_pass_through"],
];

export function findLibraryByName(name: string): LibraryExercise | null {
  const key = ghostKey(name);
  if (!key) return null;
  if (LIB_BY_KEY[key]) return LIB_BY_KEY[key];
  let best: LibraryExercise | null = null;
  let bestScore = 0;
  for (const e of LIBRARY) {
    const s = nameSimilarity(name, e.englishName);
    if (s > bestScore) {
      bestScore = s;
      best = e;
    }
  }
  return bestScore >= 0.75 ? best : null;
}

/** Longest slang phrase contained in free text (token-aligned). */
export function findLibraryBySlang(text: string): LibraryExercise | null {
  const hay = ` ${ghostKey(text)} `;
  let best: { id: string; len: number } | null = null;
  for (const [phrase, id] of SLANG) {
    const p = ` ${ghostKey(phrase)} `;
    if (p.trim() && hay.includes(p) && (!best || p.length > best.len)) best = { id, len: p.length };
  }
  return best ? LIB_BY_ID[best.id] ?? null : null;
}

export interface AltOptions {
  jointFriendly?: boolean;
  noJumping?: boolean;
  excludeIds?: string[];
  excludeEquipment?: Equipment[];
}

function allowed(e: LibraryExercise, o: AltOptions): boolean {
  if (o.excludeIds?.includes(e.id)) return false;
  if (o.noJumping && e.highImpact) return false;
  if (o.excludeEquipment?.length && e.equipment.every((q) => o.excludeEquipment!.includes(q))) return false;
  return true;
}

function rank(cands: LibraryExercise[], o: AltOptions): LibraryExercise | null {
  if (!cands.length) return null;
  if (o.jointFriendly) {
    const jf = cands.filter((c) => c.jointFriendly);
    if (jf.length) return jf[0];
  }
  return cands[0];
}

/** Zero-equipment alternative hitting the same muscle (and pattern when possible). */
export function roomAlternativeFor(
  ex: { libraryId?: string; muscleGroup: string; englishName: string },
  o: AltOptions = {},
): LibraryExercise | null {
  const lib = ex.libraryId ? LIB_BY_ID[ex.libraryId] : findLibraryByName(ex.englishName);
  if (lib?.room) return lib;
  if (lib?.roomAltId && LIB_BY_ID[lib.roomAltId] && allowed(LIB_BY_ID[lib.roomAltId], o)) {
    const alt = LIB_BY_ID[lib.roomAltId];
    if (!o.jointFriendly || alt.jointFriendly) return alt;
  }
  const rooms = LIBRARY.filter((e) => e.room && allowed(e, o));
  const samePattern = lib ? rooms.filter((e) => e.pattern === lib.pattern && e.muscleGroup === lib.muscleGroup) : [];
  const sameMuscle = rooms.filter((e) => e.muscleGroup === ex.muscleGroup);
  return rank(samePattern, o) ?? rank(sameMuscle, o) ?? rank(rooms.filter((e) => e.muscleGroup === "full_body" || e.muscleGroup === "core"), o);
}

/** Movement patterns that train the same muscle in a similar way (weight = closeness). */
const SIMILAR: Partial<Record<Pattern, Partial<Record<Pattern, number>>>> = {
  push_incline: { fly: 3, push_h: 2 },
  push_h: { push_incline: 3, fly: 2 },
  fly: { push_incline: 3, push_h: 2 },
  push_v: { lateral: 2 },
  lateral: { push_v: 2, rear_delt: 1 },
  pull_v: { pull_h: 2 },
  pull_h: { pull_v: 2, rear_delt: 2 },
  rear_delt: { pull_h: 2 },
  squat: { lunge: 2, leg_iso: 1 },
  lunge: { squat: 2, glute: 1 },
  hinge: { glute: 2, leg_iso: 1 },
  glute: { hinge: 2, lunge: 1 },
  leg_iso: { hinge: 1, squat: 1 },
  curl: {},
  extension: {},
  core_anti: { hold: 2, core_flex: 1 },
  core_flex: { core_anti: 2, hold: 1 },
  hold: { core_anti: 2 },
  cardio: { power: 1 },
};

// Gear that is a single shared station: if it's busy, alternatives must avoid it.
// "machine" and "cardio_machine" are categories of *different* units, so they stay allowed.
const SHARED_GEAR: Equipment[] = ["barbell", "dumbbell", "cable", "bench", "kettlebell", "pullup_bar"];

/** "Machine Taken!" — same muscle (and closest movement pattern) on different gear. */
export function gymAlternativeFor(
  ex: { libraryId?: string; muscleGroup: string; englishName: string; equipment?: Equipment[] },
  o: AltOptions & { room?: boolean } = {},
): LibraryExercise | null {
  const lib = ex.libraryId ? LIB_BY_ID[ex.libraryId] : findLibraryByName(ex.englishName);
  const busy = (ex.equipment ?? lib?.equipment ?? []).filter((q) => SHARED_GEAR.includes(q));
  const exclude = [...(o.excludeIds ?? []), ...(lib ? [lib.id] : [])];
  const muscle = lib?.muscleGroup ?? ex.muscleGroup;
  const pool = LIBRARY.filter(
    (e) =>
      allowed(e, { ...o, excludeIds: exclude }) &&
      (o.room ? e.room : true) &&
      e.muscleGroup === muscle &&
      !e.equipment.some((q) => busy.includes(q)),
  );
  if (!pool.length) return null;
  const scored = pool
    .map((e, order) => {
      let score = 0;
      if (lib && e.pattern === lib.pattern) score += 4;
      else if (lib) score += SIMILAR[lib.pattern]?.[e.pattern] ?? 0;
      if (!o.room && !e.room) score += 2; // at the gym, prefer real gear over bodyweight
      if (o.jointFriendly && e.jointFriendly) score += 1;
      return { e, score, order };
    })
    .sort((a, b) => b.score - a.score || a.order - b.order);
  return scored[0].e;
}

/** Joint-friendly replacement for the same muscle (soreness check-in). */
export function jointFriendlyAlternativeFor(
  ex: { libraryId?: string; muscleGroup: string; englishName: string },
  room: boolean,
): LibraryExercise | null {
  const lib = ex.libraryId ? LIB_BY_ID[ex.libraryId] : findLibraryByName(ex.englishName);
  const pool = LIBRARY.filter((e) => e.jointFriendly && !e.highImpact && (!room || e.room) && e.id !== lib?.id);
  const samePattern = lib ? pool.filter((e) => e.pattern === lib.pattern && e.muscleGroup === lib.muscleGroup) : [];
  const sameMuscle = pool.filter((e) => e.muscleGroup === (lib?.muscleGroup ?? ex.muscleGroup));
  return samePattern[0] ?? sameMuscle[0] ?? null;
}
