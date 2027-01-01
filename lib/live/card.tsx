import { ImageResponse } from "next/og";
import type { Look } from "./browser";

// A picture made of the business's own words: one line from its site, in its own colours. Drawn
// by code, so it costs nothing and can't say anything the site doesn't.

const WIDTH = 1200, HEIGHT = 900, SQUARE = 1080;

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const HEX = /^#[0-9a-f]{6}$/i;
/** Their colour behind the words if it can be read on. If not, their paper on their ink: a pale card is lost in a white feed. */
export function colours(look: Look | null): { back: string; text: string } {
  const ok = (c: string | null | undefined): c is string => !!c && HEX.test(c);
  if (ok(look?.accent)) for (const text of ["#ffffff", "#141513"]) if (contrast(look.accent, text) >= 4.5) return { back: look.accent, text };
  const pair = [ok(look?.paper) ? look.paper : "#ffffff", ok(look?.ink) ? look.ink : "#141513"].sort((x, y) => light(x) - light(y));
  return contrast(pair[0], pair[1]) >= 7 && light(pair[0]) < 0.05 ? { back: pair[0], text: pair[1] } : { back: "#141513", text: "#ffffff" };
}

/** What fits on a card: the line itself, or the sentence of it that does. */
export function cardLine(quote: string): string | null {
  const q = quote.replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();
  const line = q.length <= 130 ? q : q.split(/(?<=[.!?])\s+/).find((s) => s.length >= 20 && s.length <= 130) ?? "";
  return line.split(" ").length >= 3 ? line : null;
}

export async function wordsCard(line: string, o: { brand: string; domain: string; look: Look | null; /** For Instagram, which cuts anything wider. */ square?: boolean }): Promise<string | null> {
  const { back, text } = colours(o.look), size = line.length > 95 ? 76 : line.length > 60 ? 90 : line.length > 32 ? 108 : 132;
  try {
    const res = new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: back, color: text, padding: "84px 88px 72px" }}>
          <div style={{ display: "flex", fontSize: size, lineHeight: 1.08, letterSpacing: "-0.035em", maxWidth: o.square ? 904 : 1020 }}>{line}</div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontSize: 34, letterSpacing: "-0.01em" }}>
            <div style={{ display: "flex" }}>{o.brand}</div>
            {o.brand.toLowerCase() === o.domain.toLowerCase() ? null : <div style={{ display: "flex" }}>{o.domain}</div>}
          </div>
        </div>
      ),
      o.square ? { width: SQUARE, height: SQUARE } : { width: WIDTH, height: HEIGHT },
    );
    return `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch (e) {
    console.warn(JSON.stringify({ event: "live_card_failed", error: String(e).slice(0, 160) }));
    return null;
  }
}
