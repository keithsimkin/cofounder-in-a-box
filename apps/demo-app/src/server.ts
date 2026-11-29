import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";
import { PostHog } from "posthog-node";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const PRICE_ID = process.env.STRIPE_PRICE_ID || "price_demo_placeholder";
const PUBLISHABLE = process.env.STRIPE_PUBLISHABLE_KEY || "pk_test_placeholder";
const POSTHOG_KEY = process.env.POSTHOG_PROJECT_API_KEY || "";
const POSTHOG_HOST = process.env.POSTHOG_HOST || "https://us.i.posthog.com";

const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripe = stripeKey?.startsWith("sk_")
  ? new Stripe(stripeKey, { apiVersion: "2024-11-20.acacia" })
  : null;

const posthog = POSTHOG_KEY
  ? new PostHog(POSTHOG_KEY, { host: POSTHOG_HOST })
  : null;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    app: "ripple",
    stripe: Boolean(stripe),
    posthog: Boolean(posthog),
  });
});

app.get("/api/config", (_req, res) => {
  res.json({
    publishableKey: PUBLISHABLE,
    priceId: PRICE_ID,
    posthogKey: POSTHOG_KEY || null,
    posthogHost: POSTHOG_HOST,
    stripeReady: Boolean(stripe),
  });
});

/** Fire a "download" / app_install event (stands in for store downloads). */
app.post("/api/download", async (req, res) => {
  const distinctId = String(req.body?.distinctId || `anon_${Date.now()}`);
  if (posthog) {
    posthog.capture({
      distinctId,
      event: "download",
      properties: { source: "ripple_cta", demo: true },
    });
  }
  res.json({ ok: true, distinctId, event: "download" });
});

app.post("/api/checkout", async (req, res) => {
  const distinctId = String(req.body?.distinctId || `anon_${Date.now()}`);
  if (posthog) {
    posthog.capture({
      distinctId,
      event: "checkout_started",
      properties: { plan: "pro", demo: true },
    });
  }

  if (!stripe) {
    return res.status(503).json({
      error: "Stripe not configured. Set STRIPE_SECRET_KEY (test mode).",
      mock: true,
    });
  }

  try {
    const origin = `${req.protocol}://${req.get("host")}`;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: PRICE_ID, quantity: 1 }],
      success_url: `${origin}/dashboard.html?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/pricing.html?checkout=canceled`,
      metadata: { distinctId, demo: "true" },
    });
    res.json({ url: session.url, id: session.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "checkout failed";
    res.status(500).json({ error: message });
  }
});

app.post("/api/checkout-complete", async (req, res) => {
  const distinctId = String(req.body?.distinctId || "unknown");
  if (posthog) {
    posthog.capture({
      distinctId,
      event: "checkout_completed",
      properties: { demo: true },
    });
  }
  res.json({ ok: true });
});

/**
 * Safe demo stats (for the happy path). Crash path is ?force=crash — planted bug
 * PostHog $exception / error tracking should capture when hit from the browser.
 */
app.get("/api/dashboard-stats", (req, res) => {
  const active = 3;
  const downloads = 42;
  if (req.query.force === "crash") {
    // Intentional bug: divides by zero → Infinity → throw.
    const mrrCents = 2900;
    const brokenMrr = (mrrCents * active * active) / 0;
    if (!Number.isFinite(brokenMrr)) {
      throw new Error(
        "Ripple dashboard crash: computeMrr() returned Infinity (planted demo bug)",
      );
    }
    return res.json({ mrr: brokenMrr, active, downloads });
  }
  // Correct cents→dollars conversion for the non-crash path.
  res.json({ mrr: 87, active, downloads });
});

app.get("/api/seed-info", (_req, res) => {
  res.json({
    note: "Seed Stripe test subscriptions in the Stripe dashboard or via scripts/seed-stripe.mjs",
    suggested: [
      { status: "active", plan: "$29/mo" },
      { status: "active", plan: "$9/mo" },
      { status: "canceled", plan: "$29/mo" },
      { status: "past_due", plan: "$29/mo" },
      { status: "trialing", plan: "$29/mo" },
    ],
  });
});

process.on("unhandledRejection", (reason) => {
  console.error("unhandledRejection", reason);
});

app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error(err);
    if (posthog) {
      posthog.capture({
        distinctId: "server",
        event: "$exception",
        properties: {
          $exception_message: err.message,
          $exception_type: err.name,
          demo: true,
          planted_bug: true,
        },
      });
    }
    res.status(500).json({ error: err.message, planted: true });
  },
);

app.listen(PORT, () => {
  console.log(`Ripple demo listening on :${PORT}`);
});

async function shutdown() {
  if (posthog) await posthog.shutdown();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
