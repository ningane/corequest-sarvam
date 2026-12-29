// First-run onboarding flags, kept apart from the game save so "Reset demo save"
// does not replay the tour.
export const TOUR_KEY = "corequest.tour.v1";
export const HINTS_KEY = "corequest.hints.v1";

export function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function writeFlag(key: string): void {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    /* private mode / storage full: the flag just won't persist */
  }
}
