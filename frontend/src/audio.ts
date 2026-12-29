// Tiny WebAudio chiptune blips + playback for Bulbul TTS replies.
let ctx: AudioContext | null = null;

function audioCtx(): AudioContext | null {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function beep(kind: "done" | "hit" | "crit" = "done"): void {
  const ac = audioCtx();
  if (!ac) return;
  const notes = kind === "crit" ? [660, 880, 1320] : kind === "hit" ? [220] : [523, 784];
  notes.forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    const t0 = ac.currentTime + i * 0.09;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.06, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
    osc.connect(gain).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.09);
  });
}

let current: HTMLAudioElement | null = null;

/** Plays a base64 audio clip (Bulbul TTS). Resolves false if the browser blocks it. */
export async function playBase64Audio(b64: string, mime = "audio/mpeg"): Promise<boolean> {
  try {
    current?.pause();
    current = new Audio(`data:${mime};base64,${b64}`);
    await current.play();
    return true;
  } catch {
    return false;
  }
}
