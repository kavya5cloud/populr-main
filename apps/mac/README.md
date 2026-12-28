# Populr SEO for Mac

A native Mac app (SwiftUI, macOS 14 or later) with the same checker as the extension, the
pull request check and the site. `engine.ts` runs the shared rules from `lib/seo` in a hidden
web view, and the app fetches the pages for it.

- **Overview**: a bar for every page (taller means more to fix), where to start, what changed
  since the last check, and the home page as Google, a shared link and an AI assistant show it.
- **Issues**: each problem with why it matters, how to fix it and where it is, with
  instructions to paste into any coding AI.
- **Pages**: every page in a table you can sort and search, with its own previews.
- Add any website, or pick one that's running on this Mac.
- "Check every day" checks a site once a day while the app is open, menu bar included, and
  sends a notification when something gets worse. The Overview shows how it has done over time.

Everything is kept in `~/Library/Application Support/Populr SEO`. Nothing is sent to Populr.

## Build

    node apps/mac/build.mjs             # this Mac, about ten seconds
    node apps/mac/build.mjs --release   # Intel and Apple silicon, with a .dmg

It needs Apple's Command Line Tools, not Xcode. The version is in `version.json`.

## Sharing it

Without Apple's paid developer membership ($99 a year), other Macs refuse to open it until the
person allows it in System Settings. With the membership, sign and notarize it:

    POPULR_SIGN="Developer ID Application: …" POPULR_NOTARY=<notarytool profile> node apps/mac/build.mjs --release

## How it looks

One piece of glass over moving light. `Sources/Flow.swift` draws the light on the graphics chip: green when a
website is in order, gold at the edges when something is worth fixing, and coral when something is broken.
It slows down behind other windows, stops when nobody can see it, and stands still for people who asked
their Mac for less motion or to save power.
`Sources/Style.swift` holds the colors, glass, buttons and movement. Words are white on every screen, in light and dark.
Headings are Host Grotesk (`Resources`, SIL Open Font License); everything else is the system's font.
The window works down to 900 by 600.

## Test builds

`POPULR_SNAP=1` adds `Snap.swift`, which saves pictures of the window and quits, without coming
to the front. It has its own bundle id, so it never touches the real app's settings. Set
`POPULR_DATA` to a throwaway folder. The options are at the top of `Snap.swift`.
