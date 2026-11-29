/**
 * Optional: seed Stripe TEST-mode products/prices/subscriptions.
 * Requires STRIPE_SECRET_KEY=sk_test_... in env. Never commit live keys.
 *
 *   node apps/demo-app/scripts/seed-stripe.mjs
 */
import "dotenv/config";
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key?.startsWith("sk_test_")) {
  console.error("Set STRIPE_SECRET_KEY to a sk_test_ key");
  process.exit(1);
}

const stripe = new Stripe(key);

const product = await stripe.products.create({
  name: "Ripple Pro",
  metadata: { demo: "hacksgiving" },
});

const monthly = await stripe.prices.create({
  product: product.id,
  unit_amount: 2900,
  currency: "usd",
  recurring: { interval: "month" },
});

const starter = await stripe.prices.create({
  product: product.id,
  unit_amount: 900,
  currency: "usd",
  recurring: { interval: "month" },
});

console.log("Created product", product.id);
console.log("Set STRIPE_PRICE_ID=", monthly.id);
console.log("Starter price", starter.id);
console.log(
  "Create test subscriptions in the Stripe Dashboard (Customers → add subscription) with mix of active / canceled / past_due / trialing.",
);
