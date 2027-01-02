import { monthOf } from "./meter";
import { PICTURES_A_MONTH } from "./plans";
import { usageRepo } from "./usage-store";

// Drawing a picture is the one thing here that costs real money each time, so each account has a
// number a month. Counted before it is drawn, and given back if nothing came of it.

const who = (userId: string) => `picture:${userId}`;
export const drawnBack = (userId: string, now = Date.now()) => usageRepo().add(who(userId), monthOf(now), -1).catch(() => 0);

/** "ok", or why not. Fails closed, unlike the rest: with no count there is no limit on what this can cost. */
export async function drawOne(userId: string, now = Date.now()): Promise<"ok" | "busy" | "used_up"> {
  const used = await usageRepo().add(who(userId), monthOf(now), 1).catch(() => null);
  if (used === null) return "busy";
  if (used <= PICTURES_A_MONTH) return "ok";
  await drawnBack(userId, now);
  return "used_up";
}
