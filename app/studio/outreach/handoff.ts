// A cold email written on the dashboard, carried to the page that sends it to real businesses.

const KEY = "populr_cold_email";
export type ColdEmail = { about: string; kind: string; place: string; text: string };

/** "restaurants in Leeds" is a kind of business and a place. */
export function kindAndPlace(search: string): { kind: string; place: string } {
  const m = search.trim().match(/^(.+?)\s+(?:in|near|around)\s+(.+)$/i);
  return m ? { kind: m[1], place: m[2] } : { kind: search.trim(), place: "" };
}

/** Kept in this tab only, and for one visit. */
export function carryColdEmail(about: string, search: string, text: string): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ about, ...kindAndPlace(search), text } satisfies ColdEmail)); } catch { /* they can type it */ }
}

export function takeColdEmail(): ColdEmail | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const d = raw ? (JSON.parse(raw) as ColdEmail) : null;
    return d && [d.about, d.kind, d.place, d.text].every((v) => typeof v === "string") ? d : null;
  } catch { return null; }
}
