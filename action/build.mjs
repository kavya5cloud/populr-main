// Bundles the check into one file, with the same rules the site and the extension use.
import { rolldown } from "rolldown";
const bundle = await rolldown({ input: new URL("./src/main.ts", import.meta.url).pathname, platform: "node" });
await bundle.write({ file: new URL("./dist/index.js", import.meta.url).pathname, format: "cjs", codeSplitting: false });
