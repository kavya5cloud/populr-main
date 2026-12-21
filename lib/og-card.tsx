import { ImageResponse } from "next/og";

// The one social card, parameterised.
//
// Why this exists: Next merges metadata shallowly. A page that sets its own `openGraph`
// replaces the parent's object wholesale — so the image from app/opengraph-image.tsx
// silently vanished from every page that customised its title. That was /guides, every
// guide and /early-access: precisely the pages people share. They unfurled on LinkedIn,
// WhatsApp and X as a bare link while /privacy, which set nothing, kept its image.
//
// A file-based opengraph-image in a segment is attached after that segment's own metadata,
// so it survives. Each such file renders through here, which keeps one design rather than
// four that drift.
//
// System fonts on purpose: the build never depends on fetching a font file.

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

/** The site's light, drawn with gradients because the renderer can't blur a picture. Dark enough
 *  everywhere that white text on it clears 4.5:1. */
export const OG_LIGHT =
  "linear-gradient(118deg, rgba(8,34,25,0) 34%, rgba(120,168,138,.42) 47%, rgba(8,34,25,0) 60%), " +
  "linear-gradient(112deg, rgba(8,34,25,0) 66%, rgba(168,186,140,.34) 80%, rgba(8,34,25,0) 94%), " +
  "linear-gradient(125deg, #0b2a1f 0%, #1c4a39 38%, #143a2c 62%, #0c2b20 100%)";

export function OgLogo({ size = 40 }: { size?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.3, fontSize: size, color: "#ffffff", letterSpacing: "-0.035em" }}>
      <svg width={size * 0.86} height={size * 0.86} viewBox="9 7 43 43" fill="#ffffff" stroke="#ffffff" strokeWidth="4.5" strokeLinejoin="round">
        <path d="M13.5 27.5 L47 12 L31.5 45.5 L28 31 Z" />
      </svg>
      Populr
    </div>
  );
}

export function ogCard({ eyebrow, title, sub }: { eyebrow?: string; title: string; sub?: string }) {
  // A long guide title at 84px runs off the card. Step down rather than truncate — a
  // half-title in a share preview reads as a bug.
  const titleSize = title.length > 60 ? 58 : title.length > 38 ? 70 : 84;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "space-between", background: "#0b2a1f", backgroundImage: OG_LIGHT,
          padding: "60px 80px", fontFamily: "system-ui, sans-serif", color: "#ffffff", textAlign: "center",
        }}
      >
        <OgLogo />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
          <div style={{ display: "flex", justifyContent: "center", fontSize: titleSize, letterSpacing: "-0.03em", lineHeight: 1.1, maxWidth: 1000 }}>
            {title}
          </div>
          {sub && (
            <div style={{ display: "flex", justifyContent: "center", fontSize: 28, maxWidth: 880, lineHeight: 1.4 }}>
              {sub}
            </div>
          )}
        </div>
        <div style={{ display: "flex", fontSize: 24 }}>{eyebrow ? `${eyebrow}, trypopulr.in` : "trypopulr.in"}</div>
      </div>
    ),
    OG_SIZE,
  );
}
