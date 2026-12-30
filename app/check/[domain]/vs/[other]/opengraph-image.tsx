import { ImageResponse } from "next/og";
import { DOMAIN_RE } from "@/lib/check/checks";
import { checkStore } from "@/lib/check/store";
import { OG_CONTENT_TYPE, OG_LIGHT, OG_SIZE, OgLogo } from "@/lib/og-card";

// The card for a shared comparison: both sites, both scores.

export const alt = "Two websites compared — Populr";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

const R = 118, LAP = 2 * Math.PI * R;

function Side({ domain, score }: { domain: string; score: number | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 26, width: 500 }}>
      <div style={{ display: "flex", position: "relative", width: 270, height: 270 }}>
        <svg width="270" height="270" viewBox="0 0 270 270" style={{ position: "absolute", top: 0, left: 0 }}>
          <circle cx="135" cy="135" r={R} stroke="#ffffff" strokeOpacity="0.2" strokeWidth="15" fill="none" />
          {score ? <circle cx="135" cy="135" r={R} stroke="#ffffff" strokeWidth="15" fill="none" strokeLinecap="round" strokeDasharray={`${(LAP * score) / 100} ${LAP}`} transform="rotate(-90 135 135)" /> : null}
        </svg>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 270, height: 270, fontSize: 108, letterSpacing: "-0.05em" }}>{score ?? "?"}</div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", maxWidth: 500, fontSize: domain.length > 26 ? 30 : domain.length > 18 ? 38 : 46, letterSpacing: "-0.03em" }}>{domain.length > 34 ? `${domain.slice(0, 33)}…` : domain}</div>
    </div>
  );
}

export default async function Image({ params }: { params: Promise<{ domain: string; other: string }> }) {
  const p = await params;
  const names = [p.domain, p.other].map((d) => decodeURIComponent(d).toLowerCase());
  const scores = await Promise.all(names.map(async (d) => (DOMAIN_RE.test(d) ? (await checkStore().get(d).catch(() => null))?.score ?? null : null)));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", background: "#0b2a1f", backgroundImage: OG_LIGHT, padding: "46px 60px", fontFamily: "system-ui, sans-serif", color: "#ffffff" }}>
        <OgLogo size={34} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Side domain={names[0]} score={scores[0]} />
          <div style={{ display: "flex", fontSize: 36, marginBottom: 70 }}>vs</div>
          <Side domain={names[1]} score={scores[1]} />
        </div>
        <div style={{ display: "flex", fontSize: 24 }}>Compare yours free at trypopulr.in/tools/compare-websites</div>
      </div>
    ),
    OG_SIZE,
  );
}
