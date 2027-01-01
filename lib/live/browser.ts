import { existsSync } from "node:fs";
import type { Browser, Page } from "puppeteer-core";
import { startGuardProxy, type GuardProxy } from "@/lib/net/guard-proxy";
import type { Shot, Spot } from "./types";

// The agent's own browser. A real one, with its own empty profile: no one's logins are in it, and
// it is thrown away when the agent is done. It opens the business's public pages and looks.

export const WIDE = 1180;
export const TALL = 738;
/** How far down a page is photographed when nothing further down is needed. */
const USUAL = 3_000;
const MOST = 9_000;
/** Each one is a few hundred megabytes of memory. */
const AT_ONCE = 2;

const PLACES = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
export const chromePath = (): string | null => process.env.CHROME_PATH || PLACES.find((p) => existsSync(p)) || null;

/** Counters and chat bubbles. Our visit isn't a customer's, so it shouldn't be counted as one. */
const NOT_NEEDED = /(?:google-analytics|googletagmanager|doubleclick|facebook\.net|hotjar|clarity\.ms|segment\.(?:io|com)|mixpanel|amplitude|plausible\.io|posthog|intercom|crisp\.chat|tawk\.to|drift\.com|hubspot|hs-scripts|hs-analytics|vitals\.vercel|va\.vercel-scripts|sentry\.io)/i;

/** Web pages only. The guard on the network can't see file:, which never touches the network. */
const isWeb = (url: string) => /^https?:\/\//i.test(url);
/** What a web page may load: the web, and things it made itself. */
const mayLoad = (url: string) => isWeb(url) || /^(?:data|blob):/i.test(url);

/** The look of a business, read off its own page. */
export type Look = { paper: string; ink: string; accent: string | null };

let running = 0;

export class AgentBrowser {
  look: Look | null = null;
  private constructor(private browser: Browser, private proxy: GuardProxy, private page: Page) {}

  /** Null when there is no browser on this machine, or too many are open already. */
  static async open(): Promise<AgentBrowser | null> {
    const at = chromePath();
    if (!at || running >= AT_ONCE) return null;
    running++;
    let proxy: GuardProxy | null = null, browser: Browser | null = null;
    try {
      proxy = await startGuardProxy();
      const { launch } = await import("puppeteer-core");
      browser = await launch({
        executablePath: at, headless: true, timeout: 15_000, defaultViewport: { width: WIDE, height: TALL },
        args: [
          `--proxy-server=${proxy.url}`, "--proxy-bypass-list=<-loopback>",   // not even this machine is reachable directly
          "--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
          "--mute-audio", "--hide-scrollbars", "--no-first-run", "--disable-extensions", "--disable-background-networking",
        ],
      });
      const page = await browser.newPage();
      // Says who it is, like every other request Populr makes.
      const ua = (await browser.userAgent()).replace("HeadlessChrome", "Chrome");
      await page.setUserAgent({ userAgent: `${ua} PopulrAgent/1.0 (+https://www.trypopulr.in/check)` });
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }]);
      page.on("dialog", (d) => { void d.dismiss().catch(() => undefined); });
      await page.setRequestInterception(true);
      page.on("request", (r) => {
        const skip = !mayLoad(r.url()) || !["GET", "HEAD", "OPTIONS"].includes(r.method()) || r.resourceType() === "media" || NOT_NEEDED.test(r.url());
        void (skip ? r.abort() : r.continue()).catch(() => undefined);
      });
      return new AgentBrowser(browser, proxy, page);
    } catch (e) {
      running--;
      await browser?.close().catch(() => undefined);
      proxy?.close();
      console.warn(JSON.stringify({ event: "live_browser_failed", error: String(e).slice(0, 160) }));
      return null;
    }
  }

  /** Opens a page and photographs it, far enough down to hold the line if one is given. */
  async visit(url: string, line?: string): Promise<{ shot: Shot; spots: Spot[] } | null> {
    if (!isWeb(url)) return null;
    try {
      const res = await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 });
      if (!res || res.status() >= 400 || !isWeb(this.page.url())) return null;
      await this.page.waitForNetworkIdle({ idleTime: 400, timeout: 3_500 }).catch(() => undefined);
      // Many sites only draw a section once it has been scrolled to.
      await this.page.evaluate(async (most) => {
        for (let y = 0; y < Math.min(document.documentElement.scrollHeight, most); y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 50)); }
        scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 250));
      }, MOST);
      if (!this.look) this.look = await this.page.evaluate(readLook).catch(() => null);
      const spots = line ? await this.point(line) : [];
      const full = await this.page.evaluate(() => document.documentElement.scrollHeight);
      const height = Math.round(Math.min(full, MOST, Math.max(USUAL, ...spots.map((s) => s.y + 700))));
      const looks = await this.page.evaluate(readLooks, height);
      const image = await this.page.screenshot({ type: "jpeg", quality: 62, encoding: "base64", captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDE, height } });
      return { shot: { url: this.page.url(), title: await this.page.title(), image: `data:image/jpeg;base64,${image}`, width: WIDE, height, looks }, spots: spots.filter((s) => s.y + s.h <= height) };
    } catch { return null; }
  }

  /** Where a line sits on the open page, one rectangle for each row of text. */
  point(line: string): Promise<Spot[]> {
    return this.page.evaluate(findLine, line).catch(() => []);
  }

  /** A close-up of the open page around a line, for the post. */
  async closeUp(spots: Spot[]): Promise<string | null> {
    try {
      const top = Math.min(...spots.map((s) => s.y)), full = await this.page.evaluate(() => document.documentElement.scrollHeight);
      const y = spots.length ? Math.max(0, Math.min(top - 260, full - TALL)) : 0;
      const b = await this.page.screenshot({ type: "jpeg", quality: 88, encoding: "base64", captureBeyondViewport: true, clip: { x: 0, y, width: WIDE, height: Math.min(TALL, full) } });
      return `data:image/jpeg;base64,${b}`;
    } catch { return null; }
  }

  async close(): Promise<void> {
    running--;
    await this.browser.close().catch(() => undefined);
    this.proxy.close();
  }
}

// ---- These three run inside the page, so they can use nothing from up here. ----

/** Headings and opening lines, top to bottom: what a person's eye would stop on. */
function readLooks(height: number): { text: string; spot: Spot }[] {
  const out: { text: string; spot: { x: number; y: number; w: number; h: number } }[] = [], seen = new Set<string>();
  for (const el of document.querySelectorAll<HTMLElement>("h1,h2,h3,main p,section p")) {
    const text = (el.innerText ?? "").replace(/\s+/g, " ").trim(), r = el.getBoundingClientRect(), y = r.top + scrollY;
    if (text.length < 8 || text.length > 220 || seen.has(text) || r.width < 60 || r.height < 12 || r.left < 0 || r.left + 30 > innerWidth || y < 0 || y + r.height > height) continue;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || Number(st.opacity) < 0.3) continue;
    seen.add(text);
    out.push({ text: text.slice(0, 120), spot: { x: Math.round(r.left), y: Math.round(y), w: Math.round(Math.min(r.width, innerWidth - r.left)), h: Math.round(r.height) } });
  }
  out.sort((a, b) => a.spot.y - b.spot.y);
  // Spread over the page instead of eight lines from the top of it.
  const few: typeof out = [];
  for (const l of out) if (!few.length || l.spot.y - few[few.length - 1].spot.y > 180) few.push(l);
  return few.slice(0, 9);
}

/** The words in order, whatever tags and punctuation sit between them. */
function findLine(line: string): Spot[] {
  const words = line.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < 2) return [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.parentElement?.tagName ?? "") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const nodes: { n: Text; from: number }[] = [];
  let all = "";
  while (walk.nextNode()) { const n = walk.currentNode as Text; nodes.push({ n, from: all.length }); all += `${n.data} `; }
  const at = (i: number) => { const k = nodes.findLastIndex((x) => x.from <= i); return { n: nodes[k].n, off: Math.min(i - nodes[k].from, nodes[k].n.length) }; };
  for (const m of all.matchAll(new RegExp(words.join("[^\\p{L}\\p{N}]{0,12}"), "giu"))) {
    const a = at(m.index), b = at(m.index + m[0].length), r = document.createRange();
    r.setStart(a.n, a.off); r.setEnd(b.n, b.off);
    const rows: { x: number; y: number; w: number; h: number }[] = [];
    for (const c of r.getClientRects()) {
      if (c.width < 4 || c.height < 6) continue;
      const last = rows[rows.length - 1], y = c.top + scrollY;
      if (last && Math.abs(last.y - y) < 8) { const right = Math.max(last.x + last.w, c.right); last.x = Math.min(last.x, c.left); last.w = right - last.x; last.h = Math.max(last.h, c.height); }
      else rows.push({ x: c.left, y, w: c.width, h: c.height });
    }
    const shown = rows.filter((s) => s.x >= 0 && s.x < innerWidth && s.y >= 0).slice(0, 8);
    if (shown.length) return shown.map((s) => ({ x: Math.round(s.x), y: Math.round(s.y), w: Math.round(s.w), h: Math.round(s.h) }));
  }
  return [];
}

/** Their paper, their ink, and the colour of their biggest button. */
function readLook(): Look {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const hex = (css: string): [string, number, number] | null => {
    c.clearRect(0, 0, 1, 1); c.fillStyle = "#000"; c.fillStyle = css; c.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
    if (a < 200) return null;
    const most = Math.max(r, g, b), least = Math.min(r, g, b);
    return [`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`, most ? (most - least) / most : 0, most];
  };
  const bg = (el: Element | null) => (el ? hex(getComputedStyle(el).backgroundColor) : null);
  const size = new Map<string, number>();
  for (const el of document.querySelectorAll<HTMLElement>("a,button,[role=button]")) {
    const r = el.getBoundingClientRect(), k = bg(el);
    if (!k || k[1] < 0.28 || k[2] < 40 || r.width < 40 || r.height < 20 || r.width > 700) continue;
    size.set(k[0], (size.get(k[0]) ?? 0) + Math.min(r.width * r.height, 20_000));
  }
  const h = document.querySelector("h1") ?? document.body;
  return { paper: bg(document.body)?.[0] ?? bg(document.documentElement)?.[0] ?? "#ffffff", ink: hex(getComputedStyle(h).color)?.[0] ?? "#141513", accent: [...size].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
}
