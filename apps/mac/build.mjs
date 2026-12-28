// Builds Populr SEO.app with nothing but Apple's Command Line Tools. No Xcode needed.
//   node apps/mac/build.mjs           for this Mac, quickly
//   node apps/mac/build.mjs --release for Intel and Apple silicon, as a .dmg
// To share it without a warning on other Macs, set POPULR_SIGN to a "Developer ID Application"
// identity and POPULR_NOTARY to a notarytool keychain profile. Both come with Apple's paid
// developer membership, and stay in this Mac's keychain.
import { rolldown } from "rolldown";
import { execFile, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const here = import.meta.dirname;
const release = process.argv.includes("--release");
const { version } = JSON.parse(readFileSync(path.join(here, "version.json"), "utf8"));
const build = path.join(here, "build"), app = path.join(build, "Populr SEO.app"), inside = path.join(app, "Contents");
const run = (cmd, ...a) => execFileSync(cmd, a, { stdio: ["ignore", "inherit", "inherit"] });
const start = (cmd, ...a) => promisify(execFile)(cmd, a).catch((e) => { console.error(e.stderr); process.exit(1); });

// The icon only changes when its drawing does, so it's kept between builds.
const icon = path.join(here, ".cache", "AppIcon.icns");
rmSync(build, { recursive: true, force: true });
for (const d of ["MacOS", "Resources"]) mkdirSync(path.join(inside, d), { recursive: true });

const bundle = await rolldown({ input: path.join(here, "engine.ts"), platform: "browser" });
await bundle.write({ file: path.join(inside, "Resources/engine.js"), format: "iife", name: "engine", codeSplitting: false });

const sources = readdirSync(path.join(here, "Sources")).filter((f) => f.endsWith(".swift")).map((f) => path.join(here, "Sources", f));
const compile = (arch) => start("xcrun", "swiftc", "-swift-version", "5", release ? "-O" : "-Onone", "-parse-as-library", "-target", `${arch}-apple-macos14.0`, ...(process.env.POPULR_SNAP ? ["-D", "SNAP"] : []), ...sources, "-o", path.join(build, `populr-${arch}`));
const archs = release ? ["arm64", "x86_64"] : [process.arch === "arm64" ? "arm64" : "x86_64"];
const draw = async () => {
  if (existsSync(icon) && statSync(icon).mtimeMs > statSync(path.join(here, "icon.swift")).mtimeMs) return;
  mkdirSync(path.dirname(icon), { recursive: true });
  await start("xcrun", "swiftc", "-swift-version", "5", path.join(here, "icon.swift"), "-o", path.join(build, "icon"));
  run(path.join(build, "icon"), path.join(build, "AppIcon.iconset"));
  run("iconutil", "-c", "icns", path.join(build, "AppIcon.iconset"), "-o", icon);
};
await Promise.all([...archs.map(compile), draw()]);
run("xcrun", "lipo", "-create", ...archs.map((a) => path.join(build, `populr-${a}`)), "-output", path.join(inside, "MacOS/Populr SEO"));

cpSync(icon, path.join(inside, "Resources/AppIcon.icns"));
cpSync(path.join(here, "Resources"), path.join(inside, "Resources"), { recursive: true });

writeFileSync(path.join(inside, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>in.trypopulr.seo${process.env.POPULR_SNAP ? ".test" : ""}</string>
<key>CFBundleName</key><string>Populr SEO</string>
<key>CFBundleExecutable</key><string>Populr SEO</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
<key>NSHumanReadableCopyright</key><string>Populr</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/></dict>
</dict></plist>
`);
const sign = process.env.POPULR_SIGN;
run("codesign", "--force", "--sign", sign || "-", ...(sign ? ["--options", "runtime", "--timestamp"] : []), app);
run("codesign", "--verify", "--strict", app);

if (release) {
  const dmg = path.join(build, `Populr-SEO-${version}.dmg`), stage = mkdtempSync(path.join(tmpdir(), "populr-dmg-"));
  // Outside the project, because of the link to Applications: a tool that follows links would walk into it.
  cpSync(app, path.join(stage, "Populr SEO.app"), { recursive: true, verbatimSymlinks: true });
  run("ln", "-s", "/Applications", path.join(stage, "Applications"));
  // macOS sometimes says it's busy just after an app is signed, so this gets three tries.
  for (let left = 3; left--;) {
    try { run("hdiutil", "create", "-quiet", "-ov", "-volname", "Populr SEO", "-srcfolder", stage, "-format", "UDZO", dmg); break; }
    catch (e) { if (!left) throw e; await new Promise((r) => setTimeout(r, 2000)); }
  }
  unlinkSync(path.join(stage, "Applications"));
  rmSync(stage, { recursive: true });
  if (sign) {
    run("codesign", "--sign", sign, "--timestamp", dmg);
    if (process.env.POPULR_NOTARY) { run("xcrun", "notarytool", "submit", dmg, "--keychain-profile", process.env.POPULR_NOTARY, "--wait"); run("xcrun", "stapler", "staple", dmg); }
  }
}
