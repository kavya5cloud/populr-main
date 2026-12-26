# Populr SEO for Mac

A native Mac app (SwiftUI, macOS 14 or later) with the same checker as the extension, the
pull request check and the site. `engine.ts` runs the shared rules from `lib/seo` in a hidden
web view, and the app fetches the pages for it.

- Add websites, or pick one that's running on this Mac.
- What to fix, most serious first, with instructions to paste into any coding AI.
- Every page as Google shows it, as it looks when shared, and as AI assistants read it.
- What changed since the last check.
- "Check every day" checks a site once a day while the app is open, menu bar included, and
  sends a notification when something gets worse.

Everything is kept in `~/Library/Application Support/Populr SEO`. Nothing is sent to Populr.

## Build

    node apps/mac/build.mjs             # this Mac, about ten seconds
    node apps/mac/build.mjs --release   # Intel and Apple silicon, with a .dmg

It needs Apple's Command Line Tools, not Xcode. The version is in `version.json`.

## Sharing it

Without Apple's paid developer membership ($99 a year), other Macs refuse to open it until the
person allows it in System Settings. With the membership, sign and notarize it:

    POPULR_SIGN="Developer ID Application: …" POPULR_NOTARY=<notarytool profile> node apps/mac/build.mjs --release

## Test builds

`POPULR_SNAP=1` adds `Snap.swift`, which runs one check, saves a picture of the window and
quits, without coming to the front. Set `POPULR_DATA` to a throwaway folder.
