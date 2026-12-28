// Populr SEO for Mac, as the site offers it.
//
// `file` is what the Download button points at. It stays null until there is a copy that Apple
// has checked (signed and notarized): without that, every Mac but ours refuses to open the app.
// Until then /mac takes email addresses, and nothing on the site says the app is out.
//
// To release: put the signed .dmg in public/downloads and set `file` to its path.

export type MacApp = { file: string | null; needs: string };

export const MAC_APP: MacApp = {
  file: null,
  needs: "macOS 14 or later, on Apple silicon and Intel",
};
