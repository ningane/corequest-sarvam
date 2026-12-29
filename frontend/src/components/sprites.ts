// Original 24x24 pixel-art bosses, drawn as character grids ('.' = transparent).
import type { BossId } from "../state/types";

export interface Sprite {
  palette: Record<string, string>;
  rows: string[];
}

export const SPRITES: Record<BossId, Sprite> = {
  // A stone golem running on fumes: ember eyes, glowing cracks, steam vents.
  burnout_golem: {
    palette: { K: "#0b0b1a", D: "#3d4163", G: "#5d6390", L: "#8f96c4", O: "#ff8c42", Y: "#ffd23f", W: "#d9d7ff" },
    rows: [
      "........WW..W...........",
      ".......W..WW.W..........",
      "........KKKKKKKK........",
      "......KKLLLLLLLLKK......",
      ".....KLLGGGGGGGGLLK.....",
      "....KLGGGGGGGGGGGGLK....",
      "....KLGKKKGGGGKKKGLK....",
      "....KGGKYOKGGKOYKGGK....",
      "....KGGKOOKGGKOOKGGK....",
      "....KGGGKKGGGGKKGGGK....",
      "....KGGGGGDDDDGGGGGK....",
      "....KDGGGDKKKKDGGGDK....",
      ".....KDGGGGGGGGGGDK.....",
      "..KKKKKDDGGGGGGDDKKKKK..",
      ".KLLLKGGGGGDDGGGGGKLLLK.",
      "KLGGGKGGGGOGGOGGGGKGGGLK",
      "KGGGGKGGGGGOOGGGGGKGGGGK",
      "KGGGKKGGGGOGGOGGGGKKGGGK",
      "KDDDK.KGGGGGGGGGGK.KDDDK",
      ".KKK..KGGGGKKGGGGK..KKK.",
      "......KGGGK..KGGGK......",
      "......KDDDK..KDDDK......",
      ".....KKKKKK..KKKKKK.....",
      "........................",
    ],
  },
  // A dragon that never leaves the couch: droopy eyes, belly up, cyan sofa.
  sedentary_dragon: {
    palette: { K: "#0b0b1a", P: "#7b4dd6", p: "#a970ff", B: "#4a2a8c", Y: "#ffd23f", W: "#ffffff", R: "#ff4757", C: "#2de2e6", c: "#159ba0" },
    rows: [
      "........................",
      ".....KK.......KK........",
      "....KppK.....KppK.......",
      "....KPPPKKKKKPPPK.......",
      ".....KPPPPPPPPPK........",
      "....KPPPPPPPPPPPK.......",
      "...KPPWWKPPPWWKPPK......",
      "...KPPWKKPPPWKKPPK......",
      "...KPPPPPPPPPPPPPK......",
      "..KPPPPPRRRRRPPPPPK.....",
      "..KPPPPKKKKKKKPPPPK.....",
      "...KPPPPPPPPPPPPPK......",
      "....KKPPPPPPPPPKK..KK...",
      "...KBBKPYYYYYPKBBKKppK..",
      "..KBBBKPYYYYYPKBBBKPPK..",
      "..KBBKPPYYYYYPPKBBKPK...",
      "...KKKPPYYYYYPPKKKPPK...",
      ".....KPPPYYYPPPPPPPK....",
      "..KKKKKKKKKKKKKKKKKKKK..",
      ".KCCCCCCCCCCCCCCCCCCCCK.",
      ".KCccccccccccccccccccCK.",
      ".KCCCCCCCCCCCCCCCCCCCCK.",
      ".KKK................KKK.",
      "........................",
    ],
  },
  // A hooded wraith lit only by the phone it can't put down.
  doomscroll_wraith: {
    palette: { K: "#0b0b1a", S: "#2a2f6b", s: "#4d56b0", E: "#9cff57", H: "#2de2e6", h: "#d8fdff" },
    rows: [
      "........................",
      ".........KKKKKK.........",
      ".......KKssssssKK.......",
      "......KssSSSSSSssK......",
      ".....KsSSSSSSSSSSsK.....",
      ".....KsSSKKSSKKSSsK.....",
      ".....KsSKEEKKEEKSsK.....",
      ".....KsSSKKSSKKSSsK.....",
      ".....KsSSSSSSSSSSsK.....",
      "....KssSSSSKKSSSSssK....",
      "....KsSSSSSSSSSSSSsK....",
      "...KsSSSSKKKKKKSSSSsK...",
      "...KsSSSKHHHHHHKSSSsK...",
      "..KssSSSKHhhHHHKSSSssK..",
      "..KsSSSSKHHHHHHKSSSSsK..",
      "..KsSSSSKHHHHHHKSSSSsK..",
      "..KsSSSSKKKKKKKKSSSSsK..",
      "..KsSSSSSSSSSSSSSSSSsK..",
      "..KsSSSSSSSSSSSSSSSSsK..",
      "..KsSKSSSKSSSSKSSSKSsK..",
      "..KsK.KSK.KSSK.KSK.KsK..",
      "..KK...K...KK...K...KK..",
      "........................",
      "........................",
    ],
  },
};

/** Collapses each row into horizontal runs so the SVG stays light. */
export function spriteRuns(sprite: Sprite): Array<{ x: number; y: number; w: number; fill: string }> {
  const runs: Array<{ x: number; y: number; w: number; fill: string }> = [];
  sprite.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === "." || !sprite.palette[ch]) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w] === ch) w++;
      runs.push({ x, y, w, fill: sprite.palette[ch] });
      x += w;
    }
  });
  return runs;
}
