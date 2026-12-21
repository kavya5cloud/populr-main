import type { Silk } from "@/app/components/home/cards";

const SILKS: Silk[] = ["teal", "plum", "clay", "sky", "moss", "rose", "indigo", "ochre"];

/** A guide keeps its colour for good: it comes from its address, not its place in the list. */
export const guideSilk = (slug: string): Silk => SILKS[[...slug].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % SILKS.length];

export const onDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
