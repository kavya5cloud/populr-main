// The GitHub workflow that checks every pull request, written into the project.

export const ACTION = "kavya5cloud/populr-seo@v1";
export const WORKFLOW_FILE = ".github/workflows/populr-seo.yml";
export type Preview = "vercel" | "netlify" | "build" | "files";

/** How this project's pull requests can be read: from a preview, by starting it, or from its files. */
export function previewOf(files: string[], hasStart: boolean): Preview {
  if (files.some((f) => /^(vercel\.(json|ts)|\.vercel\/project\.json)$/.test(f))) return "vercel";
  if (files.includes("netlify.toml")) return "netlify";
  if (hasStart) return "build";
  return files.some((f) => /^((public|static|www|site|docs|src)\/)?index\.html$/.test(f)) ? "files" : "vercel";
}

const NODE = (cache?: string) => `      - uses: actions/setup-node@v7
        with:
          node-version: 24
${cache ? `          cache: ${cache}\n` : ""}`;

/** `pinned`: package.json names its package manager's version. The pnpm step needs one or the other, never both. */
const manager = (files: string[], pinned: boolean) => {
  const has = (f: string) => files.includes(f);
  if (has("pnpm-lock.yaml")) return { setup: `      - uses: pnpm/action-setup@v6\n${pinned ? "" : "        with:\n          version: 10\n"}${NODE("pnpm")}`, install: "pnpm install --frozen-lockfile", run: "pnpm" };
  if (has("yarn.lock")) return { setup: NODE("yarn"), install: "yarn install --frozen-lockfile", run: "yarn" };
  if (has("bun.lock") || has("bun.lockb")) return { setup: `      - uses: oven-sh/setup-bun@v2\n${NODE()}`, install: "bun install --frozen-lockfile", run: "bun run" };
  return has("package-lock.json") ? { setup: NODE("npm"), install: "npm ci", run: "npm run" } : { setup: NODE(), install: "npm install", run: "npm run" };
};

type Options = { files: string[]; start?: string | null; port?: number; folder?: string; pinned?: boolean };

export function workflowFor(kind: Preview, o: Options): string {
  const write = (w: { on: string; when?: string; group: string; ref?: string; deployments?: boolean; steps: string }) => `# Checks each pull request the way Google and AI assistants would read it, and comments
# when a change would hurt the site's SEO. It runs on GitHub, and needs no account or key.
# https://www.trypopulr.in/developers/docs#pull-requests
name: SEO check

on: ${w.on}

permissions:
  contents: read
  pull-requests: write
${w.deployments ? "  deployments: read\n" : ""}
concurrency:
  group: seo-\${{ ${w.group} }}
  cancel-in-progress: true

jobs:
  seo:
${w.when ? `    # Only once a pull request's preview is up.\n    if: ${w.when}\n` : ""}    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
        with:
${w.ref ? `          ref: \${{ ${w.ref} }}\n` : ""}          persist-credentials: false
${w.steps}`;

  if (kind === "vercel") return write({
    on: "deployment_status", deployments: true, group: "github.event.deployment.ref", ref: "github.event.deployment.sha",
    when: "github.event.deployment_status.state == 'success' && !startsWith(github.event.deployment.environment, 'Production')",
    steps: `      - uses: ${ACTION}
        # If your previews ask for a password, add Vercel's bypass secret:
        # with:
        #   vercel-bypass: \${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}
`,
  });
  // The commit is in the group so that statuses from other tools don't cancel a check that's running.
  if (kind === "netlify") return write({
    on: "status", group: "format('{0}-{1}', github.event.sha, github.event.context)", ref: "github.event.sha",
    when: "github.event.state == 'success' && contains(github.event.context, 'netlify') && contains(github.event.target_url, 'deploy-preview-')",
    steps: `      - uses: ${ACTION}\n`,
  });
  if (kind === "files") return write({ on: "pull_request", group: "github.ref", steps: `      - uses: ${ACTION}\n        with:\n          folder: ${o.folder || "."}\n` });
  const m = manager(o.files, !!o.pinned);
  return write({
    on: "pull_request", group: "github.ref",
    steps: `${m.setup}      - run: ${m.install}
      - run: ${m.run} build
      - uses: ${ACTION}
        with:
          start: ${m.run} ${o.start ?? "start"}
          url: http://localhost:${o.port ?? 3000}
`,
  });
}
