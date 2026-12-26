import type { Metadata } from "next";
import Image from "next/image";
import { TOOLS } from "@/lib/mcp/tools";
import { EXTENSION, cursorInstallUrl, installTabs, MCP_URL, VSCODE_INSTALL_URL } from "@/lib/mcp/install";
import { CopyBlock, InstallTabs, SessionDemo } from "./DevClient";
import { OG_DEFAULTS } from "@/lib/seo";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import Site, { Band, End, Faq } from "../components/home/Site";

// Where Populr's MCP server, extension and plugin are published.
const LISTINGS = [
  { name: "MCP Registry", url: "https://registry.modelcontextprotocol.io/?q=in.trypopulr" },
  { name: "Smithery", url: "https://smithery.ai/servers/kavyax888/populr-seo" },
  { name: "Cursor Directory", url: "https://cursor.directory/plugins/populr" },
  { name: "VS Code Marketplace", url: EXTENSION.vscode },
  { name: "Open VSX", url: EXTENSION.cursor },
];

// /developers — Populr's MCP server, for the people who ship the site.
//
// One idea, said several ways: the owner approves SEO changes in Populr, and the developer's
// AI assistant applies them in the code. Every claim on the page is something the server
// actually does; the session in the hero is labelled as an example.

export const metadata: Metadata = {
  title: "SEO fixes in your code editor — MCP server",
  description: "Connect Claude Code, Cursor, VS Code or Windsurf to Populr. Your coding assistant applies your SEO fixes — titles, descriptions, structured data — in code.",
  alternates: { canonical: "/developers" },
  openGraph: { ...OG_DEFAULTS,
    type: "website", url: "/developers",
    title: "Populr MCP server — ship approved SEO fixes from your editor",
    description: "One line of config. Your AI coding assistant gets the fixes your team approved, applies them in code, and verifies they're live.",
  },
  twitter: { card: "summary_large_image", title: "Populr MCP server", description: "Ship approved SEO fixes from your code editor." },
};

const STEPS = [
  { t: "Approve in Populr", d: "Populr drafts better titles, descriptions and structured data from what each page actually says. The site owner approves them — nothing ships unapproved." },
  { t: "Apply in code", d: "Ask your assistant to apply your Populr fixes. It reads them through MCP and edits the page head or your framework's metadata — Next.js, Nuxt, Astro, plain HTML." },
  { t: "Verify it's live", d: "After you deploy, verify_page fetches the live page and checks each change is in the HTML as served. No guessing whether the build picked it up." },
];

const FAQ = [
  { q: "Do I need the Populr script on my site as well?", a: "No. The script applies approved fixes in the browser, which Google reads. Applying them in code puts them in the HTML itself, which every crawler and link preview reads. Many teams start with the script and move fixes into code as they ship." },
  { q: "Can the assistant change anything in Populr?", a: `${TOOLS.filter((t) => !t.annotations.readOnlyHint).length} of the ${TOOLS.length} tools change your Populr settings, and your editor asks you before it runs one. None edits code or deploys. Two can reach a live site, and only if Populr's script is installed on it: approving a fix, and turning on automatic mode.` },
  { q: "Which editors work?", a: "Any client that speaks MCP over HTTP: Claude Code, Cursor and VS Code (with or without the Populr extension), Windsurf, and others. The server is stateless and needs only an Authorization header." },
  { q: "What does a key give access to?", a: "Exactly one workspace's SEO settings. Keys are created and revoked in Populr, shown once, stored only as a fingerprint, and rate limited." },
  { q: "Does it cost extra?", a: `Checking your site in the extension is free and needs no account. The connected tools are part of Populr, and the first ${TRIAL_DAYS} days are free.` },
];

export default function Developers() {
  const tabs = installTabs();
  return (
    <Site>
      <main className="dv">
        <Band
          silk="indigo"
          title="Ship your SEO from your code editor"
          sub={<>Your team approves SEO changes in Populr. Your AI coding assistant applies them in the code (titles, descriptions, structured data) and checks they&apos;re live. In the HTML, where every crawler reads it.</>}
        >
          <div className="hm-acts-row">
            <a href="/app/keys" className="hm-btn">Get an access key</a>
            <a href="/developers/docs" className="hm-btn hm-btn-line">Read the docs</a>
          </div>
          <SessionDemo />
          <p className="hm-band-meta">Works with Claude Code, Cursor, VS Code and Windsurf</p>
          <p className="hm-band-meta dv-listed">
            Listed on{" "}
            {LISTINGS.map((l, i) => (
              <span key={l.name}>{i > 0 && ", "}<a href={l.url} target="_blank" rel="noopener">{l.name}</a></span>
            ))}
          </p>
        </Band>

        <section id="install" className="hm-part hm-wide dv-sec">
          <h2>One line. Then sign in</h2>
          <p className="dv-lead">Add Populr to your editor and sign in with your Populr account when it asks — there&apos;s no key to copy. Prefer a key? <a href="/app/keys">Create one</a> and the keys page fills it into these for you.</p>
          <div className="dv-ext-cta dv-oneclick">
            <a href={VSCODE_INSTALL_URL} className="hm-btn hm-btn-quiet">Add to VS Code</a>
            <a href={cursorInstallUrl()} className="hm-btn hm-btn-quiet">Add to Cursor</a>
            <span className="dv-oneclick-note">Cursor adds Populr and asks you to sign in. VS Code installs the Populr extension.</span>
          </div>
          <InstallTabs tabs={tabs} />
        </section>

        <section className="hm-part hm-wide dv-sec">
          <h2>Approve once. Ship it properly</h2>
          <ol className="dv-steps">
            {STEPS.map((s, i) => (<li key={s.t}><span>{i + 1}</span><h3>{s.t}</h3><p>{s.d}</p></li>))}
          </ol>
        </section>

        <section className="hm-part hm-wide dv-sec">
          <h2>Not everything that reads your site runs JavaScript</h2>
          <p className="dv-lead">Populr&apos;s one-line script applies approved fixes in the browser, and Google reads those. Most AI crawlers and every link preview read only the HTML as served.</p>
          <div className="dv-table-wrap">
            <table className="dv-table">
              <thead><tr><th>Who reads your page</th><th>Applied by script</th><th>Applied in code</th></tr></thead>
              <tbody>
                <tr><td>Google Search</td><td>✓</td><td>✓</td></tr>
                <tr><td>Most AI crawlers (ChatGPT, Claude, Perplexity)</td><td className="no">Usually not — they don&apos;t run JavaScript</td><td>✓</td></tr>
                <tr><td>Link previews (WhatsApp, Slack, LinkedIn, X)</td><td className="no">No</td><td>✓</td></tr>
                <tr><td>Other search engines</td><td className="no">Varies</td><td>✓</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="hm-part hm-wide dv-sec">
          <h2>{TOOLS.length} tools to set up, fix and verify without leaving your editor</h2>
          <div className="dv-tools">
            {TOOLS.map((t) => (
              <article key={t.name} className={t.annotations.readOnlyHint ? "" : "writes"}>
                <code>{t.name}</code>
                <p>{t.description}</p>
                <span className="dv-tag">{t.effect ?? "Read-only"}</span>
              </article>
            ))}
          </div>
        </section>

        <section className="hm-part hm-wide dv-split">
          <div>
            <h2>Check your site for free</h2>
            <p className="dv-lead">The Populr extension reads your site as Google and AI assistants do, shows the file behind each problem, and has your editor&apos;s own AI fix it. Then it opens the pull request, and can check every one after that. No account needed. Connect Populr later if you want new pages kept fixed too.</p>
            <div className="dv-ext-cta">
              <a href={EXTENSION.cursor} target="_blank" rel="noopener" className="hm-btn">Get it for Cursor</a>
              <a href={EXTENSION.vscode} target="_blank" rel="noopener" className="hm-btn hm-btn-quiet">Get it for VS Code</a>
              <a href="/developers/docs#vscode" className="hm-btn hm-btn-quiet">Extension guide</a>
            </div>
            <figure className="dv-shot">
              <Image src="/extension/report.png" width={2000} height={1753} sizes="(min-width:900px) 560px, 100vw" alt="The extension's report on a sample bakery website: the home page's title is cut off on Google, and each problem has a Fix with AI button and the file and line it's in." />
              <figcaption>The report on a sample bakery&apos;s website.</figcaption>
            </figure>
          </div>
          <div>
            <h2>Scoped, revocable, read-mostly</h2>
            <ul className="dv-list">
              <li>A key opens one workspace&apos;s SEO settings — nothing else.</li>
              <li>Shown once, stored as a SHA-256 fingerprint, revocable any time.</li>
              <li>{TOOLS.filter((t) => t.annotations.readOnlyHint).length} of {TOOLS.length} tools only read. The rest change only your Populr settings, and your editor asks you first.</li>
              <li>No tool edits your code or deploys. Approving a fix makes it live through Populr&apos;s snippet, if you&apos;ve installed it.</li>
              <li>Page fetches refuse private addresses and re-check every redirect.</li>
              <li>Rate limited per key.</li>
            </ul>
          </div>
        </section>

        <Faq items={FAQ} />

        <End silk="indigo" title="Your SEO, shipped like code">
          <CopyBlock label="Server URL" code={MCP_URL} />
          <a href="/app/keys" className="hm-btn">Get an access key</a>
          <a href="/developers/docs" className="hm-btn hm-btn-line">Read the docs</a>
        </End>
      </main>
    </Site>
  );
}
