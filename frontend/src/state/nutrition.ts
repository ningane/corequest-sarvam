// Deterministic macro table for common Indian gym meals. The AI parses messy
// text ("200g paneer aur 2 roti"); the app does the math. If every part of a
// meal is recognised here, these numbers win (repeatable, tamper-proof);
// otherwise the AI's estimates are used.

interface Food {
  id: string;
  names: string[]; // lowercase latin + Devanagari + Telugu spellings
  per: "100g" | "piece";
  protein: number;
  kcal: number;
  serving: number; // grams per default serving (per "100g" foods) or 1 piece
}

const FOODS: Food[] = [
  { id: "paneer", names: ["paneer", "panir", "cottage cheese", "पनीर", "పనీర్"], per: "100g", protein: 18.3, kcal: 265, serving: 100 },
  { id: "chicken", names: ["chicken breast", "chicken", "murgh", "kodi", "चिकन", "చికెన్", "కోడి"], per: "100g", protein: 31, kcal: 165, serving: 150 },
  { id: "egg_white", names: ["egg white", "egg whites", "अंडे का सफेद"], per: "piece", protein: 3.6, kcal: 17, serving: 1 },
  { id: "egg", names: ["egg", "eggs", "anda", "ande", "guddu", "gudlu", "अंडा", "अंडे", "గుడ్డు", "గుడ్లు"], per: "piece", protein: 6.3, kcal: 72, serving: 1 },
  { id: "roti", names: ["roti", "rotis", "chapati", "chapatis", "chapathi", "phulka", "रोटी", "चपाती", "చపాతీ", "రొట్టె"], per: "piece", protein: 3.5, kcal: 110, serving: 1 },
  { id: "rice", names: ["rice", "chawal", "annam", "चावल", "అన్నం"], per: "100g", protein: 2.7, kcal: 130, serving: 150 },
  { id: "dal", names: ["dal", "daal", "pappu", "दाल", "పప్పు"], per: "100g", protein: 7, kcal: 116, serving: 150 },
  { id: "rajma", names: ["rajma", "kidney beans", "राजमा"], per: "100g", protein: 8.7, kcal: 127, serving: 150 },
  { id: "chana", names: ["chana", "chole", "chickpeas", "chickpea", "छोले", "चना", "శనగలు"], per: "100g", protein: 8.9, kcal: 164, serving: 150 },
  { id: "greek_yogurt", names: ["greek yogurt", "greek yoghurt", "hung curd"], per: "100g", protein: 10, kcal: 73, serving: 150 },
  { id: "curd", names: ["curd", "dahi", "yogurt", "yoghurt", "perugu", "दही", "పెరుగు"], per: "100g", protein: 3.5, kcal: 61, serving: 150 },
  { id: "milk", names: ["milk", "doodh", "paalu", "दूध", "పాలు"], per: "100g", protein: 3.3, kcal: 62, serving: 250 },
  { id: "whey", names: ["whey", "protein shake", "protein powder", "scoop", "व्हे", "వే ప్రోటీన్"], per: "piece", protein: 24, kcal: 120, serving: 1 },
  { id: "soya", names: ["soya chunks", "soya", "soy chunks", "soyabean", "सोया", "సోయా"], per: "100g", protein: 52, kcal: 345, serving: 50 },
  { id: "tofu", names: ["tofu", "टोफू"], per: "100g", protein: 15, kcal: 145, serving: 100 },
  { id: "fish", names: ["fish", "machli", "chepa", "मछली", "చేప"], per: "100g", protein: 22, kcal: 130, serving: 150 },
  { id: "mutton", names: ["mutton", "lamb", "goat", "मटन", "మటన్"], per: "100g", protein: 25, kcal: 250, serving: 150 },
  { id: "banana", names: ["banana", "bananas", "kela", "arati", "केला", "అరటి"], per: "piece", protein: 1.3, kcal: 105, serving: 1 },
  { id: "apple", names: ["apple", "apples", "seb", "सेब", "ఆపిల్"], per: "piece", protein: 0.5, kcal: 95, serving: 1 },
  { id: "oats", names: ["oats", "oatmeal", "ओट्स", "ఓట్స్"], per: "100g", protein: 13, kcal: 380, serving: 40 },
  { id: "peanut_butter", names: ["peanut butter", "pb"], per: "100g", protein: 25, kcal: 590, serving: 32 },
  { id: "almonds", names: ["almonds", "almond", "badam", "बादाम", "బాదం"], per: "100g", protein: 21, kcal: 580, serving: 25 },
  { id: "idli", names: ["idli", "idlis", "idly", "इडली", "ఇడ్లీ"], per: "piece", protein: 2, kcal: 58, serving: 1 },
  { id: "dosa", names: ["dosa", "dosai", "dose", "डोसा", "దోస"], per: "piece", protein: 3.9, kcal: 168, serving: 1 },
  { id: "upma", names: ["upma", "उपमा", "ఉప్మా"], per: "100g", protein: 3.5, kcal: 140, serving: 200 },
  { id: "poha", names: ["poha", "पोहा"], per: "100g", protein: 2.5, kcal: 130, serving: 200 },
  { id: "biryani", names: ["biryani", "biriyani", "बिरयानी", "బిర్యానీ"], per: "100g", protein: 7.5, kcal: 170, serving: 350 },
  { id: "samosa", names: ["samosa", "samosas", "समोसा", "సమోసా"], per: "piece", protein: 4, kcal: 260, serving: 1 },
  { id: "sprouts", names: ["sprouts", "moong sprouts", "अंकुरित", "మొలకలు"], per: "100g", protein: 3, kcal: 30, serving: 100 },
  { id: "bread", names: ["bread", "toast", "slice", "slices", "ब्रेड", "బ్రెడ్"], per: "piece", protein: 2.6, kcal: 75, serving: 1 },
  { id: "protein_bar", names: ["protein bar"], per: "piece", protein: 20, kcal: 220, serving: 1 },
];

// Longest names first so "egg white" wins over "egg", "greek yogurt" over "yogurt".
const NAME_INDEX: Array<{ name: string; food: Food }> = FOODS.flatMap((f) => f.names.map((name) => ({ name, food: f }))).sort(
  (a, b) => b.name.length - a.name.length,
);

function findFood(part: string): Food | null {
  const p = ` ${part.toLowerCase()} `;
  for (const { name, food } of NAME_INDEX) {
    const isLatin = /^[a-z ]+$/.test(name);
    if (isLatin ? new RegExp(`(^|[^a-z])${name}([^a-z]|$)`).test(p) : p.includes(name)) return food;
  }
  return null;
}

export interface MealEstimate {
  proteinG: number;
  calories: number;
  grams?: number;
}

/**
 * Splits a meal into parts ("200g paneer and 2 rotis") and sums table values.
 * Returns null when any part is unknown, so the caller falls back to AI estimates.
 */
export function estimateMeal(text: string, gramsHint?: number | null): MealEstimate | null {
  const parts = text
    .toLowerCase()
    .split(/,|\+|&|\band\b|\baur\b|\bmariyu\b|\bwith\b|\bplus\b|और|మరియు/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  let protein = 0;
  let kcal = 0;
  let gramsTotal = 0;
  for (const part of parts) {
    const food = findFood(part);
    if (!food) return null;
    const gramMatch = part.match(/(\d+(?:\.\d+)?)\s*(g|gm|gms|gram|grams|ml)\b/);
    const countMatch = part.match(/(?:^|\s)(\d+(?:\.\d+)?|half|one|two|three|four|five)(?=\s|$)/);
    const words: Record<string, number> = { half: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5 };
    let grams: number | null = gramMatch ? Number(gramMatch[1]) : null;
    if (grams === null && parts.length === 1 && gramsHint && gramsHint > 0) grams = gramsHint;
    const count = countMatch ? (words[countMatch[1]] ?? Number(countMatch[1])) : 1;
    if (food.per === "100g") {
      const g = Math.min(3000, grams ?? food.serving * count);
      protein += (food.protein * g) / 100;
      kcal += (food.kcal * g) / 100;
      gramsTotal += g;
    } else {
      const pieces = Math.min(20, grams !== null && food.id !== "whey" ? Math.max(1, Math.round(grams / 50)) : count);
      protein += food.protein * pieces;
      kcal += food.kcal * pieces;
    }
  }
  return { proteinG: Math.round(protein), calories: Math.round(kcal), grams: gramsTotal || undefined };
}
