import type { NeonQueryFunction } from "@neondatabase/serverless";

// The database connection, made to hold up when many people arrive at once.
//
// Two things went wrong in a rush, and both are fixed here rather than in the forty-five files
// that talk to the database:
//
//   Every new server ran the same "create this table if it's missing" statements, and requests
//   landing together each ran all of them. A few of those lock the table they mention, so the
//   servers added to cope with a crowd queued behind each other to do nothing. Now each server
//   runs each one once, and requests that need it meanwhile share that one.
//
//   One dropped connection failed the page. Reading again is safe, so a read is tried twice.
//   A write is not: the first one may have gone through.
//
// It covers sql`…` only. sql.transaction() wants queries that haven't been sent, and reads made
// through here have been; nothing in the product uses it.

/** Statements that change nothing the second time. */
const SETUP = /^\s*(?:CREATE\s+(?:TABLE|(?:UNIQUE\s+)?INDEX|EXTENSION)\s+IF\s+NOT\s+EXISTS|ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?\S+\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS)\b/i;
const READ = /^\s*SELECT\b/i;
/** Two servers creating the same thing at the same instant: the loser gets one of these. */
const ALREADY_THERE = new Set(["23505", "42P07", "42701", "42710"]);
/** Never reached the database, or was cut off by it. */
const CONNECTION = /fetch failed|error connecting to database|ECONNRESET|ETIMEDOUT|socket hang up|terminating connection|too many connections|Control plane request failed/i;

const codeOf = (e: unknown) => String((e as { code?: unknown } | null)?.code ?? "");
const messageOf = (e: unknown) => `${(e as Error | null)?.message ?? e} ${(e as { sourceError?: Error } | null)?.sourceError?.message ?? ""}`;

export function steady<T extends NeonQueryFunction<boolean, boolean>>(sql: T, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): T {
  const setUp = new Map<string, Promise<unknown>>();

  return new Proxy(sql, {
    apply(target, self, args: [TemplateStringsArray, ...unknown[]]) {
      const run = () => Reflect.apply(target as never, self, args) as Promise<unknown>;
      const text = Array.isArray(args[0]) ? args[0].join("?") : "";

      if (args.length === 1 && SETUP.test(text)) {
        const had = setUp.get(text);
        if (had) return had;
        const made = Promise.resolve(run()).catch((e) => {
          if (ALREADY_THERE.has(codeOf(e))) return [];
          setUp.delete(text);
          throw e;
        });
        setUp.set(text, made);
        return made;
      }

      if (READ.test(text) && !/\bFOR\s+UPDATE\b/i.test(text)) {
        return Promise.resolve(run()).catch(async (e) => {
          if (!CONNECTION.test(messageOf(e))) throw e;
          await wait(120 + Math.random() * 200);
          return run();
        });
      }
      return run();
    },
  });
}
