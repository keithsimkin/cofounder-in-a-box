import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  monthlyAmountDollars,
  computeMrr,
  computeArr,
  computeLogoChurn,
  type StripeSubscription,
} from "./metrics.js";

const sample: StripeSubscription[] = [
  {
    id: "a",
    status: "active",
    items: {
      data: [
        {
          quantity: 1,
          price: {
            unit_amount: 2900,
            currency: "usd",
            recurring: { interval: "month", interval_count: 1 },
          },
        },
      ],
    },
  },
  {
    id: "b",
    status: "active",
    items: {
      data: [
        {
          quantity: 2,
          price: {
            unit_amount: 900,
            currency: "usd",
            recurring: { interval: "month", interval_count: 1 },
          },
        },
      ],
    },
  },
  {
    id: "annual",
    status: "active",
    items: {
      data: [
        {
          quantity: 1,
          price: {
            unit_amount: 12000,
            currency: "usd",
            recurring: { interval: "year", interval_count: 1 },
          },
        },
      ],
    },
  },
  {
    id: "trial",
    status: "trialing",
    items: {
      data: [
        {
          quantity: 1,
          price: {
            unit_amount: 2900,
            currency: "usd",
            recurring: { interval: "month", interval_count: 1 },
          },
        },
      ],
    },
  },
  {
    id: "canceled",
    status: "canceled",
    canceled_at: 1_700_000_000,
    items: {
      data: [
        {
          quantity: 1,
          price: {
            unit_amount: 2900,
            currency: "usd",
            recurring: { interval: "month", interval_count: 1 },
          },
        },
      ],
    },
  },
];

describe("metrics formulas", () => {
  it("monthlyAmountDollars normalizes year to month", () => {
    assert.equal(
      monthlyAmountDollars({
        quantity: 1,
        price: {
          unit_amount: 12000,
          currency: "usd",
          recurring: { interval: "year", interval_count: 1 },
        },
      }),
      10,
    );
  });

  it("computeMrr sums active only (not trialing/canceled)", () => {
    // 29 + 18 + 10 = 57
    assert.equal(computeMrr(sample), 57);
  });

  it("computeArr is mrr * 12", () => {
    assert.equal(computeArr(57), 684);
  });

  it("computeLogoChurn uses cancellations in window", () => {
    const { churn, canceled } = computeLogoChurn(
      sample,
      1_699_000_000,
      1_701_000_000,
    );
    assert.equal(canceled, 1);
    assert.ok(churn > 0);
  });
});
