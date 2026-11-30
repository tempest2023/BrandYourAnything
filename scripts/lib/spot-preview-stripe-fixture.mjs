// Preloaded only by the local acceptance server. The real Stripe SDK and the
// application's checkout, confirmation, settlement and storage paths still run.
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

assert.equal(process.env.STRIPE_SECRET_KEY, "sk_test_spot_fixture");
assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.SUPABASE_URL).hostname));
const originalFetch = globalThis.fetch;
const sessions = new Map();
globalThis.fetch = async function fixtureFetch(input, init) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return originalFetch(input, init);
  assert.equal(url.hostname, "api.stripe.com", "Acceptance traffic must stay local");
  const req = new Request(input, init);
  if (req.method === "POST" && url.pathname === "/v1/checkout/sessions") {
    const body = new URLSearchParams(await req.text());
    const id = "cs_test_" + randomUUID().replaceAll("-", "");
    const metadata = Object.fromEntries(["bid_payment_id", "laptop_slug", "environment"].map(k => [k, body.get(`metadata[${k}]`)]));
    const amount = Number(body.get("line_items[0][price_data][unit_amount]"));
    const session = {
      id, object: "checkout.session", mode: "payment", currency: "usd", amount_total: amount,
      metadata, status: "complete", payment_status: "paid",
      payment_intent: { id: "pi_" + id, status: "succeeded", amount, amount_received: amount, currency: "usd",
        metadata, application_fee_amount: Number(body.get("payment_intent_data[application_fee_amount]")) },
    };
    sessions.set(id, session);
    return Response.json({ ...session, status: "open", payment_status: "unpaid",
      url: `http://127.0.0.1:4312/${metadata.laptop_slug}?payment=success&session_id=${id}` });
  }
  const session = sessions.get(url.pathname.split("/").pop());
  assert.ok(req.method === "GET" && session, "Unexpected Stripe fixture request");
  return Response.json(session);
};
