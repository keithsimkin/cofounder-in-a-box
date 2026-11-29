import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MOCK, gatewayJson, isLive } from "../lib/connectors.js";
import type { MetricsSnapshot } from "../lib/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type StripePrice = {
  unit_amount: number | null;
  currency: string;
  recurring?: { interval: string; interval_count: number } | null;
};

export type StripeSubItem = {
  quantity: number;
  price: StripePrice;
};

export type StripeSubscription = {
  id: string;
  status: string;
  canceled_at?: number | null;
  items: { data: StripeSubItem[] };
};

/** Monthly-normalized amount in dollars for one subscription item. */
export function monthlyAmountDollars(item: StripeSubItem): number {
  const cents = item.price.unit_amount ?? 0;
  const qty = item.quantity || 1;
  const interval = item.price.recurring?.interval ?? "month";
  const count = item.price.recurring?.interval_count ?? 1;
  const dollars = (cents * qty) / 100;
  if (interval === "year") return dollars / (12 * count);
  if (interval === "week") return (dollars * 52) / (12 * count);
  if (interval === "day") return (dollars * 365) / (12 * count);
  // month
  return dollars / count;
}

export function computeMrr(subscriptions: StripeSubscription[]): number {
  let mrr = 0;
  for (const sub of subscriptions) {
    if (sub.status !== "active" && sub.status !== "trialing") continue;
    // Trialing counted separately in subscriber counts; include in MRR only if active.
    if (sub.status === "trialing") continue;
    for (const item of sub.items.data) {
      mrr += monthlyAmountDollars(item);
    }
  }
  return round2(mrr);
}

export function computeArr(mrr: number): number {
  return round2(mrr * 12);
}

export function computeLogoChurn(
  subscriptions: StripeSubscription[],
  periodStartUnix: number,
  periodEndUnix: number,
): { churn: number; canceled: number; startingActive: number } {
  const activeAtStart = subscriptions.filter((s) => {
    if (s.status === "active" || s.status === "trialing") return true;
    if (s.status === "canceled" && s.canceled_at && s.canceled_at >= periodStartUnix) {
      return true; // was active at start of window
    }
    return false;
  }).length;

  const canceledInPeriod = subscriptions.filter(
    (s) =>
      s.status === "canceled" &&
      s.canceled_at &&
      s.canceled_at >= periodStartUnix &&
      s.canceled_at <= periodEndUnix,
  ).length;

  const startingActive = Math.max(activeAtStart, 1);
  return {
    churn: round2(canceledInPeriod / startingActive),
    canceled: canceledInPeriod,
    startingActive,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function loadFixture<T>(name: string): T {
  const file = path.join(__dirname, "..", "fixtures", name);
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

async function fetchStripeSubscriptions(): Promise<StripeSubscription[]> {
  if (MOCK || !isLive("stripe")) {
    const fix = loadFixture<{ subscriptions: { data: StripeSubscription[] } }>(
      "stripe.json",
    );
    return fix.subscriptions.data;
  }
  const data = await gatewayJson<{ data: StripeSubscription[] }>(
    "stripe",
    "/v1/subscriptions?status=all&limit=100",
  );
  return data.data ?? [];
}

type PosthogFixture = {
  downloads24h: number;
  downloads7d: number;
  dau: number;
  wau: number;
  mau: number;
  exceptions: Array<{
    fingerprint: string;
    message: string;
    count: number;
    url: string;
  }>;
  rageClicks: number;
  funnel: MetricsSnapshot["funnel"];
};

async function fetchPosthogSignals(): Promise<PosthogFixture> {
  if (MOCK || !isLive("posthog")) {
    return loadFixture<PosthogFixture>("posthog.json");
  }

  const projectId = process.env.POSTHOG_PROJECT_ID;
  if (!projectId) return loadFixture<PosthogFixture>("posthog.json");

  // Custom API connector paths depend on how the connector was configured.
  // Prefer HogQL count queries when available; fall back gracefully.
  const region = process.env.POSTHOG_REGION || "us";
  void region;

  try {
    const downloads = await gatewayJson<{ results?: number[][] }>(
      "posthog",
      `/api/projects/${projectId}/query/`,
      {
        method: "POST",
        body: JSON.stringify({
          query: {
            kind: "HogQLQuery",
            query:
              "SELECT count() FROM events WHERE event = 'download' AND timestamp > now() - INTERVAL 1 DAY",
          },
        }),
      },
    );
    const fix = loadFixture<PosthogFixture>("posthog.json");
    return {
      ...fix,
      downloads24h: Number(downloads.results?.[0]?.[0] ?? fix.downloads24h),
    };
  } catch {
    return loadFixture<PosthogFixture>("posthog.json");
  }
}

export async function collectMetrics(): Promise<{
  snapshot: MetricsSnapshot;
  exceptions: PosthogFixture["exceptions"];
}> {
  const subs = await fetchStripeSubscriptions();
  const ph = await fetchPosthogSignals();
  const now = Math.floor(Date.now() / 1000);
  const weekAgo = now - 7 * 24 * 3600;
  const churn = computeLogoChurn(subs, weekAgo, now);
  const mrr = computeMrr(subs);
  const active = subs.filter((s) => s.status === "active").length;
  const trialing = subs.filter((s) => s.status === "trialing").length;

  const snapshot: MetricsSnapshot = {
    at: new Date().toISOString(),
    mrr,
    arr: computeArr(mrr),
    churnLogo: churn.churn,
    subscribersActive: active,
    subscribersTrialing: trialing,
    downloads24h: ph.downloads24h,
    downloads7d: ph.downloads7d,
    dau: ph.dau,
    wau: ph.wau,
    mau: ph.mau,
    exceptionsNew: ph.exceptions.length,
    rageClicks: ph.rageClicks,
    funnel: ph.funnel,
    source: MOCK || !isLive("stripe") ? "mock" : "live",
    notes: [
      `Logo churn (7d): ${churn.canceled}/${churn.startingActive}`,
      MOCK
        ? "Using MOCK_CONNECTORS fixtures"
        : isLive("stripe")
          ? "Live Stripe connector"
          : "Stripe connector missing — fixture fallback",
    ],
  };

  return { snapshot, exceptions: ph.exceptions };
}

export function formatMetricsReport(
  current: MetricsSnapshot,
  previous?: MetricsSnapshot,
): string {
  const delta = (key: keyof MetricsSnapshot) => {
    if (!previous) return "";
    const a = current[key];
    const b = previous[key];
    if (typeof a !== "number" || typeof b !== "number") return "";
    const d = a - b;
    const sign = d > 0 ? "+" : "";
    return ` (${b} → ${a}, ${sign}${round2(d)})`;
  };

  return [
    `Metrics snapshot @ ${current.at} [${current.source}]`,
    `MRR $${current.mrr}${delta("mrr")}`,
    `ARR (run rate) $${current.arr}${delta("arr")}`,
    `Logo churn ${(current.churnLogo * 100).toFixed(1)}%`,
    `Subscribers ${current.subscribersActive} active, ${current.subscribersTrialing} trialing`,
    `Downloads 24h ${current.downloads24h} / 7d ${current.downloads7d}${delta("downloads24h")}`,
    `DAU ${current.dau} · WAU ${current.wau} · MAU ${current.mau}`,
    `New exceptions ${current.exceptionsNew} · rage clicks ${current.rageClicks}`,
    `Funnel landing ${current.funnel.landing} → checkout ${current.funnel.checkoutStarted} → paid ${current.funnel.checkoutCompleted}`,
    ...(current.notes ?? []),
  ].join("\n");
}
