"use client";

import { useEffect, useRef } from "react";

// The drifting light behind the hero.
//
// The same formula scripts/silk.mjs uses for the still images, drawn live. The still first
// frame (public/home/hero.webp) sits underneath as a CSS background, so the hero is never
// blank: it shows before this starts, where WebGL is missing, and for anyone who has asked
// for less motion, who never gets this at all.
//
// Decoration must not slow the address field above it. The light has no fine detail, so it is
// drawn at a third of the size and stretched, at 30 frames a second, and not at all when the
// hero is off screen or the tab is hidden.

const SCALE = 0.34;
const FRAME_MS = 1000 / 30;

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAG = `
precision highp float;
uniform vec2 size;uniform float t;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.03+vec2(7.1,3.7))*.3+noise(p*4.1+vec2(1.3,9.2))*.15;}
void main(){
  vec2 q=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)/size.y;
  float a=.12,s=4.2;
  vec2 r=vec2(q.x*cos(a)+q.y*sin(a),-q.x*sin(a)+q.y*cos(a));
  float bend=noise(vec2(r.x*.9+s+t*.05,r.y*1.2+s*1.7-t*.03));
  float v=fbm(vec2(r.x*.55+s*2.3-t*.045,r.y*3.1+bend*1.5+s+t*.018));
  v+=(noise(vec2(r.x*1.6+s-t*.06,r.y*26.+bend*9.))-.5)*.02;
  float k=smoothstep(.24,.86,v)*3.;
  vec3 deep=vec3(.055,.165,.133),mid=vec3(.169,.392,.314),soft=vec3(.498,.682,.576),pale=vec3(.953,.941,.824);
  vec3 c=k<1.?mix(deep,mid,k):k<2.?mix(mid,soft,k-1.):mix(soft,pale,k-2.);
  c+=(hash(gl_FragCoord.xy+t)-.5)*.012;
  gl_FragColor=vec4(c,1.);
}`;

export default function LightField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;

    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return; // the still image stays
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const uSize = gl.getUniformLocation(program, "size");
    const uTime = gl.getUniformLocation(program, "t");

    const resize = () => {
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * SCALE));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * SCALE));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uSize, canvas.width, canvas.height);
    };

    let raf = 0, last = 0, onScreen = true;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME_MS) return;
      last = now;
      gl.uniform1f(uTime, now / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.on = "1";
    };
    const sync = () => {
      cancelAnimationFrame(raf);
      if (onScreen && document.visibilityState === "visible") raf = requestAnimationFrame(frame);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver((seen) => { onScreen = seen[seen.length - 1].isIntersecting; sync(); });
    io.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); delete canvas.dataset.on; };
    canvas.addEventListener("webglcontextlost", lost);
    sync();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
      canvas.removeEventListener("webglcontextlost", lost);
    };
  }, []);

  return <canvas ref={ref} className="hm-light" aria-hidden="true" />;
}
