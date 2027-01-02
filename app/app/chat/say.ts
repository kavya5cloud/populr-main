// Something typed on another page, carried here and sent. Kept in this tab only, for one visit.
// Never taken from the address: a link somebody was sent must not make their agents start work.
const KEY = "populr-say";
export const CHAT = "/app/chat";
export function carry(text: string): void { try { sessionStorage.setItem(KEY, text.slice(0, 2_000)); } catch { /* they can type it again */ } }
export function carried(): string { try { const t = sessionStorage.getItem(KEY) ?? ""; sessionStorage.removeItem(KEY); return t; } catch { return ""; } }
