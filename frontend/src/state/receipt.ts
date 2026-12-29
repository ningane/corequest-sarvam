// Battle Receipt stats for the current boss (logs since boss.startedAt).
import { dateKey } from "./dates";
import type { AppState } from "./types";

export interface ReceiptStats {
  bossName: string;
  bossLevel: number;
  defeated: boolean;
  hpLeft: number;
  maxHp: number;
  totalDamage: number;
  kgLifted: number;
  burnDamage: number;
  prCrits: number;
  sets: number;
  momentumScore: number;
  momentumMultiplier: number;
  fromDate: string;
  toDate: string;
}

export function receiptStats(state: AppState): ReceiptStats {
  const since = Date.parse(state.boss.startedAt) || 0;
  const logs = state.logs.sets.filter((s) => (Date.parse(s.timestamp) || 0) >= since);
  let totalDamage = 0;
  let kgLifted = 0;
  let burnDamage = 0;
  let prCrits = 0;
  let sets = 0;
  for (const s of logs) {
    totalDamage += s.damageDealt;
    sets += s.sets;
    if (s.wasPrCrit) prCrits++;
    if (s.metric === "minutes") burnDamage += s.damageDealt;
    if (s.metric === "reps" && s.weightKg) kgLifted += s.sets * s.value * s.weightKg;
  }
  return {
    bossName: state.boss.name,
    bossLevel: state.boss.level,
    defeated: !!state.boss.defeatedAt,
    hpLeft: state.boss.currentHp,
    maxHp: state.boss.maxHp,
    totalDamage,
    kgLifted: Math.round(kgLifted),
    burnDamage,
    prCrits,
    sets,
    momentumScore: state.momentum.score,
    momentumMultiplier: state.momentum.multiplier,
    fromDate: dateKey(new Date(state.boss.startedAt)),
    toDate: state.session.date,
  };
}
