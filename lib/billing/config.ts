// Where Populr is paid, and which products it sells there.
//
// Two shops. Polar stops taking our payments on 27 January 2027, so Dodo Payments takes over.
// BILLING_PROVIDER says which one Subscribe opens; until it is "dodo", nothing changes. Both
// webhooks keep listening whichever it is, so someone who paid in one shop is still heard from
// after the other opens.
//
// Everything that decides anything lives elsewhere: lib/billing/access.ts (who gets in),
// lib/billing/record.ts (what a payment event means), lib/billing/gate.ts (the one question
// routes ask).

export type BillingConfig = {
  provider: "polar" | "dodo";
  token: string;
  productId: string;
  /** The yearly plan, a separate product. Empty means yearly isn't offered. */
  yearlyProductId: string;
  /** The Pro plan, also its own product. Empty means it isn't offered. */
  proProductId: string;
  /** The UGC plan, also its own product. Empty means it isn't offered. */
  ugcProductId: string;
  /** The video pack: a one-time product, not a subscription. Empty means it isn't offered. */
  packProductId: string;
  webhookSecret: string;
  /** Both shops keep testing and real money entirely separate, down to the keys. */
  server: "sandbox" | "production";
  configured: boolean;
};

const env = (name: string) => process.env[name]?.trim() || "";

/**
 * Whether billing is switched on.
 *
 * Absent config is a normal state, not an error: the product runs on its free trial and the
 * Subscribe button stays hidden. Half-configured — a token but no product — counts as off,
 * because the alternative is a button that fails after the click.
 */
export function polarConfig(): BillingConfig {
  const token = env("POLAR_ACCESS_TOKEN"), productId = env("POLAR_PRODUCT_ID");
  return {
    provider: "polar", token, productId,
    yearlyProductId: env("POLAR_PRODUCT_ID_YEARLY"),
    proProductId: env("POLAR_PRODUCT_ID_PRO"),
    ugcProductId: env("POLAR_PRODUCT_ID_UGC"),
    packProductId: env("POLAR_PRODUCT_ID_PACK"),
    webhookSecret: env("POLAR_WEBHOOK_SECRET"),
    // Defaults to sandbox. A missing setting must not be able to charge a real card.
    server: env("POLAR_ENV").toLowerCase() === "production" ? "production" : "sandbox",
    configured: Boolean(token && productId),
  };
}

export function dodoConfig(): BillingConfig {
  const token = env("DODO_PAYMENTS_API_KEY"), productId = env("DODO_PRODUCT_ID"), webhookSecret = env("DODO_PAYMENTS_WEBHOOK_KEY");
  return {
    provider: "dodo", token, productId, webhookSecret,
    yearlyProductId: env("DODO_PRODUCT_ID_YEARLY"),
    proProductId: env("DODO_PRODUCT_ID_PRO"),
    ugcProductId: env("DODO_PRODUCT_ID_UGC"),
    packProductId: env("DODO_PRODUCT_ID_PACK"),
    server: env("DODO_PAYMENTS_ENVIRONMENT").toLowerCase() === "live_mode" ? "production" : "sandbox",
    // The webhook counts here. Without it a payment goes through and the person gets nothing.
    configured: Boolean(token && productId && webhookSecret),
  };
}

/** The shop Subscribe opens. */
export function billingConfig(): BillingConfig {
  return env("BILLING_PROVIDER").toLowerCase() === "dodo" ? dodoConfig() : polarConfig();
}

/** Whether a year can be bought. The site shows the yearly price only when it can. */
export function yearlyOffered(): boolean {
  const c = billingConfig();
  return c.configured && Boolean(c.yearlyProductId);
}

/** Which plan a main subscription is for. A grant we wrote by hand has no product, and is the full one. */
export function tierOf(sub: { productId: string | null; externalId: string }): "populr" | "pro" {
  if (sub.externalId.startsWith("comp_")) return "pro";
  // Either shop's: a plan bought in one is still that plan after the other opens.
  return sub.productId && [polarConfig().proProductId, dodoConfig().proProductId].includes(sub.productId) ? "pro" : "populr";
}
