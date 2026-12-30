import { ImageResponse } from "next/og";
import { OG_LIGHT, OG_SIZE, OgLogo } from "@/lib/og-card";
import { headline, money, totals, type Receipt } from "./shop";

// The picture a shared receipt shows: the receipt itself, leaning, with the damage in large type.

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function receiptCard(r: Receipt | null, domain: string | null, fallback: string) {
  const t = r && totals(r);
  const title = r ? headline(r, domain ?? r.domain) : fallback;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", justifyContent: "space-between", background: "#0b2a1f", backgroundImage: OG_LIGHT, padding: "56px 72px", fontFamily: "system-ui, sans-serif", color: "#fff", overflow: "hidden" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 600 }}>
          <OgLogo size={36} />
          <div style={{ display: "flex", fontSize: title.length > 78 ? 50 : 58, lineHeight: 1.12, letterSpacing: "-0.03em" }}>{title}</div>
          <div style={{ display: "flex", fontSize: 24 }}>Get your receipt at trypopulr.in/lost-sales</div>
        </div>
        {r && t && (
          <div style={{ display: "flex", flexDirection: "column", width: 400, height: 640, marginTop: -14, marginRight: -4, padding: "30px 28px", background: "#fdfdfa", color: "#1b1c1a", fontSize: 20, transform: "rotate(4deg)", boxShadow: "0 40px 80px rgba(0,0,0,.45)" }}>
            <div style={{ display: "flex", justifyContent: "center", fontSize: 28, fontWeight: 700 }}>{t.won > t.lost ? "Sales receipt" : "Lost sales receipt"}</div>
            <div style={{ display: "flex", justifyContent: "center", marginTop: 4, color: "#5c5e56" }}>{cut(r.domain, 32)}</div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 18, paddingTop: 12, borderTop: "2px dashed #8d8f86" }}>
              {r.sales.slice(0, 6).map((s, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #dcded4" }}>
                  <div style={{ display: "flex" }}>{cut(s.bought, 20)}</div>
                  <div style={{ display: "flex" }}>{money(s.budget, r.currency)}</div>
                </div>
              ))}
              {r.sales.length > 6 && <div style={{ display: "flex", padding: "8px 0", color: "#5c5e56" }}>and {r.sales.length - 6} more</div>}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, paddingTop: 14, borderTop: "2px dashed #8d8f86", fontSize: 32, fontWeight: 700, letterSpacing: "-0.03em" }}>
              <div style={{ display: "flex" }}>You lost</div>
              <div style={{ display: "flex" }}>{money(t.lostMoney, r.currency)}</div>
            </div>
            <div style={{ display: "flex", justifyContent: "center", marginTop: 14, fontSize: 17, color: "#5c5e56" }}>Pretend money. Real AI answers.</div>
          </div>
        )}
      </div>
    ),
    OG_SIZE,
  );
}
