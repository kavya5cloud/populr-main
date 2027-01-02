import type { CSSProperties } from "react";
import { LOOKS } from "@/app/app/live/apps";
import { beats, MADE, type Made } from "./hero-wall";
import "./hero-wall.css";

// The first thing anyone sees: eight agents already at work, before they have typed anything.
//
// It used to be a headline and an empty box. Of the first 152 people an ad sent here, one typed
// their website in it. This is CSS from start to finish, so it plays on a slow phone before any
// script has loaded, and it plays once. With reduced motion every window is simply shown done.

const ms = (n: number) => `${Math.round(n)}ms`;

function Window({ m, i }: { m: Made; i: number }) {
  const look = LOOKS[m.app], t = beats(m, i);
  let n = 0;
  /** Words that arrive one at a time. They hold their place from the start, so nothing jumps. */
  const type = (text: string) => text.split(/(?<=\s)/).map((w, k) => <span key={k} className="hw-w" style={{ animationDelay: ms(t.write + n++ * t.pace) }}>{w}</span>);
  return (
    <li style={{ "--c": look.colour, "--start": ms(t.start), "--write": ms(t.write), "--done": ms(t.done) } as CSSProperties}>
      <p className="hw-bar"><i>{look.mark}</i><b>{look.name}</b></p>
      <div className="hw-body">
        <div className="hw-site"><s /><s /><p><mark>{m.from}</mark></p><s /><s /><s /></div>
        <div className="hw-made" data-code={m.code || undefined}>
          {m.title && <b>{type(m.title)}</b>}
          <p>{m.cut && <><del>{type(m.cut)}</del> </>}{type(m.text)}</p>
        </div>
        <svg className="hw-cur" viewBox="0 0 20 22" width="17" height="19"><path d="M2 1.5 17.5 12l-7 1.3L7 20 2 1.5Z" /></svg>
      </div>
      <p className="hw-now"><span>Reading the website</span><span>Writing</span><span><svg viewBox="0 0 24 24" width="14" height="14"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{m.code ? "Fix ready" : m.cut ? "Ready, one line crossed out" : "Ready"}</span></p>
    </li>
  );
}

export default function HeroWall() {
  return (
    <figure className="hw" data-nosnippet="">
      <ul role="img" aria-label="Eight agents at work on one website: each finds a line on it, then writes for LinkedIn, Facebook, Google, Instagram, email, X, Reddit or a blog.">
        {MADE.map((m, i) => <Window key={m.app} m={m} i={i} />)}
      </ul>
      <figcaption>The agents&apos; real work for Latewren, a startup we made up to try them on. Shortened to fit.</figcaption>
    </figure>
  );
}
