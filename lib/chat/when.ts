import { zonedTimeToEpoch } from "@/lib/social/scheduler";

// "Tomorrow at 9", in the time where they are. Done here and not asked of the AI, which is good
// at many things and bad at calendars. What it makes of it is always shown before it counts.

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const PARTS: Record<string, [number, number]> = { morning: [9, 0], noon: [12, 0], midday: [12, 0], lunchtime: [12, 0], afternoon: [15, 0], evening: [18, 0], tonight: [20, 0], night: [20, 0] };
const HOUR = 3_600_000, DAY = 24 * HOUR;
const month = `(${MONTHS.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`).join("|")})`;

/** Year, month, day, hour and minute on the clock where they are. */
function clock(at: number, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "long", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, weekday: DAYS.indexOf(p.weekday.toLowerCase()) };
}
export const safeZone = (tz: unknown): string => { try { const z = String(tz ?? ""); new Intl.DateTimeFormat("en", { timeZone: z }); return z || "UTC"; } catch { return "UTC"; } };

/** The moment they mean, or null when they didn't name one. */
export function whenIn(said: string, now: number, tz: string): number | null {
  const t = said.toLowerCase().replace(/\bo['’]?clock\b/g, "").replace(/\s+/g, " ");
  const soon = t.match(/\bin (an?|one|two|three|\d{1,3}) (minute|min|hour|hr|day|week)s?\b/);
  if (soon) {
    const n = { a: 1, an: 1, one: 1, two: 2, three: 3 }[soon[1]] ?? Number(soon[1]);
    const unit = soon[2].startsWith("min") ? 60_000 : soon[2].startsWith("h") ? HOUR : soon[2] === "day" ? DAY : 7 * DAY;
    return Math.ceil((now + n * unit) / 60_000) * 60_000;
  }
  const here = clock(now, tz);

  // The day.
  let ahead: number | null = null, on: { month: number; day: number } | null = null;
  const dated = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${month}\\b`)) ?? null, other = t.match(new RegExp(`\\b${month} (\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`));
  if (dated || other) { const d = Number(dated ? dated[1] : other![2]), m = MONTHS.findIndex((x) => x.startsWith((dated ? dated[2] : other![1]).slice(0, 3))); if (d >= 1 && d <= 31) on = { month: m + 1, day: d }; }
  else if (/\bday after tomorrow\b/.test(t)) ahead = 2;
  else if (/\b(?:tomorrow|tmrw|tmr|tomorow)\b/.test(t)) ahead = 1;
  else if (/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/.test(t)) ahead = 0;
  else {
    const d = t.match(new RegExp(`\\b(?:(next|this|on|every) )?(${DAYS.join("|")})\\b`));
    // "every Monday" is a habit, and a post is one thing.
    if (d && d[1] !== "every") ahead = (DAYS.indexOf(d[2]) - here.weekday + 7) % 7 || 7;
  }

  // The hour. "At 9" with nothing after it is a working hour: 9 in the morning, 4 in the afternoon.
  let hour: number | null = null, minute = 0;
  const half = t.match(/\b(\d{1,2})(?:[:.](\d{2}))? ?(am|pm|a\.m\.|p\.m\.)(?![a-z])/), full = t.match(/\b(?:at |@ ?|by )?([01]?\d|2[0-3]):([0-5]\d)\b/), bare = t.match(/\b(?:at|@|around|by) ?(\d{1,2})\b(?![:.\d%])/);
  const part = Object.keys(PARTS).find((p) => new RegExp(`\\b${p}\\b`).test(t));
  if (half && +half[1] >= 1 && +half[1] <= 12) { hour = (+half[1] % 12) + (half[3].startsWith("p") ? 12 : 0); minute = +(half[2] ?? 0); }
  else if (full) { hour = +full[1]; minute = +full[2]; }
  else if (bare && +bare[1] <= 23 && (ahead !== null || on || part || /\b(?:post|schedule|send|publish|go(?:es)? out)\b/.test(t))) { hour = +bare[1]; if (hour >= 1 && hour <= (part === "morning" ? 0 : part && part !== "noon" ? 11 : 6)) hour += 12; }
  else if (part && (ahead !== null || on || /\b(?:this|in the|at) \w+/.test(t))) [hour, minute] = PARTS[part];

  if (ahead === null && !on && hour === null) return null;
  // Right now is not a time to wait for.
  if (ahead === 0 && hour === null) return null;
  const [h, m] = hour === null ? [9, 0] : [hour, minute];
  if (on) {
    const at = (year: number) => zonedTimeToEpoch({ year, month: on.month, day: on.day, hour: h, minute: m }, tz);
    return at(here.year) > now ? at(here.year) : at(here.year + 1);
  }
  const at = (days: number) => { const d = new Date(Date.UTC(here.year, here.month - 1, here.day + days)); return zonedTimeToEpoch({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: h, minute: m }, tz); };
  // "At 9" said at ten means tomorrow's nine.
  return ahead === null ? (at(0) > now ? at(0) : at(1)) : at(ahead) > now ? at(ahead) : ahead === 0 ? null : at(ahead + 7);
}

/** "tomorrow at 9:00 AM", on their clock. */
export function sayWhen(at: number, now: number, tz: string): string {
  const a = clock(at, tz), b = clock(now, tz), days = Math.round((Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)) / DAY);
  const time = new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : `on ${new Date(at).toLocaleDateString("en-GB", { weekday: "long", timeZone: tz, ...(days > 6 ? { day: "numeric", month: "long" } : {}) })}`;
  return `${day} at ${time}`;
}
