import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { buildLocalApp, localAppEnvironment, localStack, startLocalApp } from "./lib/local-stack.mjs";

const local = localStack();
// Enables the public bid form for copy verification. Never submit Checkout.
const env = { ...localAppEnvironment(local), ENABLE_AUTOMATIC_REFUNDS: "0", STRIPE_SECRET_KEY: "local-ui-placeholder" };
const port = 4313;
const auth = { persistSession: false, autoRefreshToken: false };
const admin = createClient(local.apiUrl, local.secretKey, { auth });

async function checked(result) {
  const { data, error } = await result;
  assert.ifError(error);
  return data;
}

async function expectStatus(promise, status) {
  const response = await promise;
  if (response.status !== status) assert.fail(`Expected ${status}, got ${response.status} • ${(await response.text()).slice(0, 500)}`);
  return response;
}

async function fixtureUser(tag, ids) {
  const email = `${tag}-${randomUUID()}@example.test`;
  const password = randomUUID();
  const { user } = await checked(admin.auth.admin.createUser({ email, password, email_confirm: true }));
  ids.push(user.id);
  const client = createClient(local.apiUrl, local.publishableKey, { auth });
  const { session } = await checked(client.auth.signInWithPassword({ email, password }));
  return { id: user.id, email, password, client, headers: { Authorization: `Bearer ${session.access_token}` } };
}

async function screenshot(page, name) {
  const dir = process.env.DELIVERY_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true, animations: "disabled" });
}

async function refundCopy(browser, baseUrl, slug, automatic) {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.route("**/api/stripe/checkout/cs_test_LocalNotice**", route => route.fulfill({ json: { status: "refund_pending" } }));
    await page.goto(`${baseUrl}/${slug}?payment=success&session_id=cs_test_LocalNotice`);
    for (const [locale, expected] of [
      ["en", automatic ? "initiated automatically" : "manually"],
      ["zh", automatic ? "自动发起" : "手动处理"],
      ["es", automatic ? "se inicia automáticamente" : "manual"],
    ]) {
      await page.locator(".language-switch select").first().selectOption(locale);
      const pending = { en: automatic ? "automatic processing" : "manual refund", zh: automatic ? "自动处理" : "手动处理", es: automatic ? "automáticos" : "manualmente" };
      await page.locator(".payment-notice--refund_pending").getByText(pending[locale], { exact: false }).waitFor();
      const faq = page.locator("details").filter({ has: page.locator("p", { hasText: expected }) });
      if (await faq.last().getAttribute("open") === null) await faq.last().locator("summary").click();
      await faq.last().locator("p").filter({ hasText: expected }).first().waitFor();
      await page.locator(".lid-spot--1").click();
      const dialog = page.getByRole("dialog");
      await dialog.locator("small").filter({ hasText: expected }).first().waitFor();
      await dialog.locator(".dialog-close").click();
    }
  } finally { await page.close(); }
}

test("closed placement delivery on a local database and two independent browsers", { timeout: 240_000 }, async (t) => {
  await buildLocalApp(env);
  let app = await startLocalApp(env, port);
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const ids = [];
  const slug = `delivery-${randomUUID().slice(0, 8)}`;
  const auctionId = randomUUID();
  const code = randomUUID();
  const manager = { "x-auction-manager-key": code };
  const title = "Studio laptop · Winter placements";
  const pathName = `/${slug}/delivery`;
  const api = `${app.baseUrl}/api/auctions/${slug}`;
  const delivery = `${api}/delivery`;
  const get = (headers, query = "") => fetch(delivery + query, { headers });
  const post = (headers, action, revision, body, spot = 1, type = "image/png") => fetch(
    `${delivery}?spot=${spot}&revision=${revision}&action=${action}`,
    { method: "POST", headers: { ...headers, ...(body ? { "Content-Type": type } : {}) }, body });
  try {
    const seller = await fixtureUser("seller", ids);
    const buyer = await fixtureUser("buyer", ids);
    const other = await fixtureUser("second", ids);
    const loser = await fixtureUser("outbid", ids);
    const now = Date.now();
    await checked(admin.from("ba_dev_laptops").insert({
      id: auctionId, slug, title, owner_name: "Studio", owner_email: seller.email, owner_user_id: seller.id,
      manager_key_hash: createHash("sha256").update(code).digest("hex").slice(0, 32),
      tagline: "Independent studio placements", story: "A local studio fixture for checking placement delivery.",
      laptop_model: "MacBook Pro", goal_cents: 120000, small_opening_bid_cents: 1000, medium_opening_bid_cents: 2000,
      large_opening_bid_cents: 4000, min_increment_cents: 1000, stripe_account_id: `acct_local${randomUUID().slice(0, 8)}`,
      stripe_charges_enabled: true, stripe_payouts_enabled: true, auction_closes_at: new Date(now + 86400000).toISOString(), idempotency_key: randomUUID(),
    }));
    const spots = await checked(admin.from("ba_dev_laptop_spots").insert(["Lid center", "Left edge", "Right edge"].map((name, i) => ({
      laptop_id: auctionId, position: i + 1, name, size: "L", dimensions: "9 × 6 cm", opening_bid_cents: 4000, min_increment_cents: 1000,
    }))).select("id,position").order("position"));
    const updateAuction = (patch) => checked(admin.from("ba_dev_laptops").update(patch).eq("id", auctionId));
    async function settle(user, amount, brand) {
      const payment = await checked(admin.from("ba_dev_laptop_bid_payments").insert({
        laptop_id: auctionId, spot_position: 1, bid_amount_cents: amount, deposit_amount_cents: Math.round(amount * .2),
        bidder_name: brand, bidder_email: user.email.toUpperCase(), status: "paid", stripe_payment_intent_id: `pi_local${randomUUID()}`, idempotency_key: randomUUID(),
      }).select("id").single());
      const settled = await checked(admin.rpc("ba_dev_settle_laptop_bid_payment", { p_payment_id: payment.id }));
      assert.equal(settled[0].accepted, true);
    }
    await updateAuction({ status: "closed" });
    await expectStatus(get(manager), 404);
    await updateAuction({ status: "published" });
    await settle(loser, 65000, "Former leader");
    await settle(buyer, 75005, "Northline Studio");
    await checked(admin.from("ba_dev_laptop_bids").insert({ laptop_id: auctionId, spot_id: spots[1].id, amount_cents: 4000,
      bidder_email: other.email, bidder_name: "Second studio", idempotency_key: randomUUID() }));
    await checked(admin.from("ba_dev_laptop_spots").update({ current_bid_cents: 4000, current_bidder_name: "Second studio", bid_count: 1 }).eq("id", spots[1].id));

    await t.test("open auction is private; both runtime refund modes reach localized FAQ and checkout", async () => {
      await expectStatus(get(manager), 404);
      await refundCopy(browser, app.baseUrl, slug, false);
      await app.stop();
      app = await startLocalApp({ ...env, ENABLE_AUTOMATIC_REFUNDS: "1" }, port);
      await refundCopy(browser, app.baseUrl, slug, true);
      await app.stop();
      app = await startLocalApp(env, port);
    });
    await t.test("clock expiry and explicit closure; winner and legacy amounts; scoped and revoked credentials", async () => {
      await updateAuction({ auction_closes_at: new Date(now - 1000).toISOString() });
      const list = async (headers) => (await (await expectStatus(get(headers), 200)).json()).deliveries;
      const winners = await list(manager);
      assert.deepEqual(winners.map(r => r.position), [1, 2]);
      assert.deepEqual(await list(seller.headers), winners);
      const [win] = await list(buyer.headers);
      assert.equal(win.buyer, true); assert.equal(win.seller, false);
      assert.equal(win.total, 75005); assert.equal(win.deposit, 15001);
      assert.equal(JSON.stringify(win).includes("@"), false);
      const legacy = await list(other.headers);
      assert.deepEqual(legacy.map(r => r.position), [2]); assert.equal(legacy[0].deposit, null);
      await checked(loser.client.auth.updateUser({ data: { email: buyer.email, owner_user_id: seller.id } }));
      await expectStatus(get(loser.headers), 404);
      await expectStatus(get({ "x-auction-manager-key": randomUUID() }), 404);
      await expectStatus(get({}), 401);
      await expectStatus(get({ authorization: "Bearer invalid", "x-bidder-email": buyer.email }), 401);
      await expectStatus(post(other.headers, "receive", 0), 404);
      await updateAuction({ manager_key_hash: null });
      await expectStatus(get(manager), 404);
      await updateAuction({ status: "closed", auction_closes_at: new Date(now + 86400000).toISOString(),
        manager_key_hash: createHash("sha256").update(code).digest("hex") });
      assert.equal((await list(manager)).length, 2);
      await expectStatus(post(buyer.headers, "receive", 0), 409);
      await expectStatus(post(manager, "artwork", 0, Buffer.from("no")), 403);
      await expectStatus(post(buyer.headers, "artwork", 0, Buffer.from("<svg/>")), 415);
      await expectStatus(post(buyer.headers, "artwork", 0, Buffer.alloc(3 * 1024 * 1024 + 1)), 413);
      await expectStatus(post(manager, "approve", 0, undefined, 3), 404);
      const publicResult = await (await expectStatus(fetch(api), 200)).json();
      assert.ok(!JSON.stringify(publicResult).includes("received_at"));
    });
    await t.test("browser roles cannot read the base tables or call private functions directly in either namespace", async () => {
      const anon = createClient(local.apiUrl, local.publishableKey, { auth });
      for (const prefix of ["ba_dev", "ba_prod"]) for (const client of [anon, buyer.client]) {
        assert.equal((await client.from(`${prefix}_deliveries`).select("*")).error?.code, "42501");
        const args = { p_slug: slug, p_user: seller.id, p_email: buyer.email, p_hashes: [] };
        for (const [name, extra] of [["list", {}], ["media", { p_position: 1, p_revision: 0, p_kind: "artwork" }],
          ["update", { p_position: 1, p_revision: 0, p_action: "receive", p_image: null }]]) {
          assert.equal((await client.rpc(`${prefix}_delivery_${name}`, { ...args, ...extra })).error?.code, "42501");
        }
      }
    });

    await t.test("buyer signs in from final results; seller approves the exact artwork; private proof and receipt persist", async () => {
      const buyerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const sellerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const buyerPage = await buyerContext.newPage();
      const sellerPage = await sellerContext.newPage();
      for (const page of [buyerPage, sellerPage]) {
        page.setDefaultTimeout(10000);
        await page.route(/^https?:\/\//, (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      }
      const logo = await sharp(Buffer.from('<svg width="540" height="180" xmlns="http://www.w3.org/2000/svg"><rect width="540" height="180" rx="20" fill="#234733"/><path d="m42 126 42-74 42 74h-22L84 89l-21 37z" fill="#d8eeae"/><text x="147" y="106" font-family="Helvetica" font-size="45" font-weight="700" fill="white">NORTHLINE</text></svg>')).png().toBuffer();
      const proof = await sharp("public/macbook.webp").resize({ width: 640 }).flatten({ background: "#f6f8f5" }).composite([{ input: await sharp(logo).resize(125).png().toBuffer(), gravity: "center" }]).jpeg().toBuffer();
      const [logoInput, proofInput] = [
        { name: "northline.png", mimeType: "image/png", buffer: logo },
        { name: "installation.jpg", mimeType: "image/jpeg", buffer: proof },
      ];
      try {
        await buyerPage.goto(`${app.baseUrl}/${slug}`);
        await buyerPage.getByRole("link", { name: /Placement delivery/ }).click();
        await buyerPage.getByRole("link", { name: "Sign in", exact: true }).click();
        await buyerPage.locator('input[type="email"]').fill(buyer.email);
        await buyerPage.locator('input[type="password"]').fill(buyer.password);
        await buyerPage.locator('form button[type="submit"]').click();
        await buyerPage.waitForURL(`**${pathName}`);
        await buyerPage.getByText("USD 600.04").waitFor();
        await buyerPage.getByLabel("Choose final logo").setInputFiles(logoInput);
        await buyerPage.getByAltText("Final logo").waitFor();
        await sellerPage.goto(`${app.baseUrl}/manage`);
        await sellerPage.getByLabel("Auction address", { exact: true }).fill(`${app.baseUrl}/${slug}`);
        await sellerPage.getByLabel("Recovery code", { exact: true }).fill(code);
        await sellerPage.getByRole("button", { name: "Verify and add" }).click();
        await sellerPage.getByRole("link", { name: /Placement delivery/ }).click();
        await sellerPage.getByRole("button", { name: "Approve this logo" }).waitFor();
        const replaced = buyerPage.waitForResponse(res => res.url().includes("revision=2&media=artwork") && res.status() === 200);
        await buyerPage.getByLabel("Replace logo").setInputFiles(logoInput);
        await replaced;
        await sellerPage.getByRole("button", { name: "Approve this logo" }).click();
        await sellerPage.getByText(/This placement changed/).waitFor();
        await sellerPage.getByRole("button", { name: "Approve this logo" }).click();
        await sellerPage.getByLabel("Add installation photo").waitFor({ state: "attached" });
        await expectStatus(post(buyer.headers, "artwork", 3, logo), 409);
        await sellerPage.getByLabel("Add installation photo").setInputFiles(proofInput);
        await sellerPage.getByAltText("Installation photo").waitFor();
        await sellerPage.locator('img[alt="Installation photo"]').evaluate(img => img.decode());
        await expectStatus(post(manager, "receive", 4), 403);
        const media = "?spot=1&revision=4&media=photo";
        await expectStatus(get(other.headers, media), 404);
        await expectStatus(get({}, media), 401);
        const imageResponse = await expectStatus(get(buyer.headers, media), 200);
        assert.match(imageResponse.headers.get("cache-control"), /no-store/);
        assert.equal((await sharp(Buffer.from(await imageResponse.arrayBuffer())).metadata()).format, "webp");
        await screenshot(sellerPage, "seller-desktop");
        await buyerPage.getByRole("button", { name: "Refresh" }).click();
        await buyerPage.getByRole("button", { name: "Confirm receipt" }).click();
        await buyerPage.getByText("Receipt confirmed", { exact: true }).waitFor();
        await buyerPage.reload();
        await buyerPage.getByText("Receipt confirmed", { exact: true }).waitFor();
        await buyerPage.locator('img[alt="Installation photo"]').evaluate(img => img.decode());
        assert.equal(await buyerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await screenshot(buyerPage, "buyer-mobile");
        await expectStatus(post(buyer.headers, "receive", 5), 409);
        await expectStatus(post(manager, "photo", 5, proof, 1, "image/jpeg"), 409);
        await sellerPage.getByLabel("Placement", { exact: true }).selectOption("2");
        await sellerPage.getByText("Unrecorded").first().waitFor();
        assert.equal(await sellerPage.getByText("Unrecorded").count(), 2);
      } finally { await buyerContext.close(); await sellerContext.close(); }
    });
    await t.test("concurrent submissions serialize and refunded winners lose access to their saved proof", async () => {
      const pixels = await sharp({ create: { width: 2, height: 2, channels: 3, background: "green" } }).png().toBuffer();
      const writes = await Promise.all([post(other.headers, "artwork", 0, pixels, 2), post(other.headers, "artwork", 0, pixels, 2)]);
      assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
      await updateAuction({ status: "published" });
      await expectStatus(get(seller.headers), 404);
      await updateAuction({ status: "closed" });
      const payments = admin.from("ba_dev_laptop_bid_payments");
      const winning = await checked(payments.select("id").eq("laptop_id", auctionId).eq("status", "accepted").single());
      await checked(payments.update({ status: "refund_pending" }).eq("id", winning.id));
      await expectStatus(get(buyer.headers), 404);
      await checked(payments.update({ status: "refunded" }).eq("id", winning.id));
      await expectStatus(get(buyer.headers, "?spot=1&revision=5&media=photo"), 404);
    });
  } finally {
    await browser.close();
    await app.stop();
    await checked(admin.from("ba_dev_laptops").delete().eq("id", auctionId));
    for (const id of ids) await checked(admin.auth.admin.deleteUser(id));
  }
});
