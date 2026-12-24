/** The company documents. On its own so the browser can read the list without the writer. */
export const DOC_KINDS = ["product", "compet", "voice", "strategy", "llms"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
