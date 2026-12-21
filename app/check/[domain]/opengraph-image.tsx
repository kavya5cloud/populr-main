import { ImageResponse } from "next/og";
import { OG_CONTENT_TYPE, OG_LIGHT, OG_SIZE, OgLogo } from "@/lib/og-card";
import { DOMAIN_RE } from "@/lib/check/checks";
import { checkStore } from "@/lib/check/store";

// The card that shows when a result is shared: the domain, the score, and the grade.

export const alt = "SEO & AI readiness score — Populr";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

const RING = 2 * Math.PI * 164;

export default async function Image({ params }: { params: Promise<{ domain: string }> }) {
  const domain = decodeURIComponent((await params).domain).toLowerCase();
  const result = DOMAIN_RE.test(domain) ? await checkStore().get(domain).catch(() => null) : null;
  const score = result?.score ?? null;
  const pct = score ?? 0;
  const nameSize = domain.length > 26 ? 52 : domain.length > 18 ? 64 : 76;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#0b2a1f", backgroundImage: OG_LIGHT, padding: "60px 72px", fontFamily: "system-ui, sans-serif", color: "#ffffff", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%", maxWidth: 640 }}>
          <OgLogo size={36} />
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", fontSize: nameSize, letterSpacing: "-0.03em", lineHeight: 1.08 }}>{domain}</div>
            <div style={{ display: "flex", fontSize: 28 }}>
              {result ? `${result.passed} of ${result.total} SEO and AI checks passed` : "Not checked yet"}
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 24 }}>Check yours free at trypopulr.in/check</div>
        </div>
        <div style={{ display: "flex", position: "relative", width: 380, height: 380 }}>
          <svg width="380" height="380" viewBox="0 0 380 380" style={{ position: "absolute", top: 0, left: 0 }}>
            <circle cx="190" cy="190" r="164" stroke="#ffffff" strokeOpacity="0.2" strokeWidth="20" fill="none" />
            {pct > 0 && <circle cx="190" cy="190" r="164" stroke="#ffffff" strokeWidth="20" fill="none" strokeLinecap="round" strokeDasharray={`${(RING * pct) / 100} ${RING}`} transform="rotate(-90 190 190)" />}
          </svg>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: 380, height: 380 }}>
            <div style={{ display: "flex", fontSize: 150, letterSpacing: "-0.05em", lineHeight: 1 }}>{score ?? "?"}</div>
            <div style={{ display: "flex", fontSize: 28 }}>out of 100</div>
          </div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
