// Test-process preload. Only the fake Stripe key and loopback Supabase are supported.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.STRIPE_SECRET_KEY, "sk_test_photo_fixture");
assert.equal(new URL(process.env.SUPABASE_URL).hostname, "127.0.0.1");
const localFetch = globalThis.fetch;
const sessions = new Map();
globalThis.fetch = async function (input, init) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname !== "api.stripe.com") {
    assert.ok(
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
      "Only local services may be reached",
    );
    return localFetch(input, init);
  }
  const request = new Request(input, init);
  assert.equal(request.headers.get("stripe-account"), "acct_photoFixture");
  if (request.method === "POST" && url.pathname === "/v1/checkout/sessions") {
    const params = new URLSearchParams(await request.text());
    const id = "cs_test_" + randomUUID().replaceAll("-", "");
    const amount = Number(params.get("line_items[0][price_data][unit_amount]"));
    const metadata = Object.fromEntries(
      ["bid_payment_id", "laptop_slug", "environment"].map((k) => [k, params.get("metadata[" + k + "]")]),
    );
    const redirect = params.get("success_url").replace("{CHECKOUT_SESSION_ID}", id);
    assert.equal(new URL(redirect).origin, "http://127.0.0.1:4311");
    sessions.set(id, {
      id,
      object: "checkout.session",
      status: "complete",
      payment_status: "paid",
      currency: "usd",
      mode: "payment",
      amount_total: amount,
      metadata,
      payment_intent: {
        id: "pi_" + id.slice(8),
        status: "succeeded",
        currency: "usd",
        amount,
        amount_received: amount,
        metadata,
        application_fee_amount: Number(params.get("payment_intent_data[application_fee_amount]")),
      },
    });
    return Response.json({ id, object: "checkout.session", status: "open", url: redirect });
  }
  const session = sessions.get(url.pathname.split("/").pop());
  assert.ok(request.method === "GET" && session, "Unexpected payment fixture request");
  return Response.json(session);
};
