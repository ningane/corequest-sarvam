// Static coach lines and summaries are stored as language-neutral tokens
// ("i18n:coach.logged?dmg=310") and rendered at display time, so switching
// EN/HI/TE re-localizes them instantly. AI replies are stored as plain text.

export const MSG_PREFIX = "i18n:";
export const SUMMARY_SEP = " ¦ ";

export type MsgParams = Record<string, string | number | undefined | null>;

export function msg(key: string, params?: MsgParams): string {
  if (!params) return `${MSG_PREFIX}${key}`;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${MSG_PREFIX}${key}?${s}` : `${MSG_PREFIX}${key}`;
}

export function decodeMsg(s: string): { key: string; params: Record<string, string> } | null {
  if (!s.startsWith(MSG_PREFIX)) return null;
  const body = s.slice(MSG_PREFIX.length);
  const q = body.indexOf("?");
  const key = q >= 0 ? body.slice(0, q) : body;
  const params: Record<string, string> = {};
  if (q >= 0) new URLSearchParams(body.slice(q + 1)).forEach((v, k) => (params[k] = v));
  return { key, params };
}

export function joinSummaries(parts: string[]): string | null {
  const clean = parts.filter(Boolean);
  return clean.length ? clean.join(SUMMARY_SEP) : null;
}

export function splitSummaries(s: string | null): string[] {
  return s ? s.split(SUMMARY_SEP).filter(Boolean) : [];
}
