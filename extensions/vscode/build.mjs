// Bundles the extension into out/. It shares its checks with the site (../../lib/seo), so the
// two can't disagree, and a bundle is what carries those files into the package.
import { rolldown } from "rolldown";

for (const name of ["extension", "proxy"]) {
  const bundle = await rolldown({ input: `src/${name}.ts`, platform: "node", external: ["vscode"] });
  await bundle.write({ file: `out/${name}.js`, format: "cjs", codeSplitting: false });
}
