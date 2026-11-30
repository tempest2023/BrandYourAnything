import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import * as THREE from "three";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";
import { localStack, localAppEnvironment, buildLocalApp, stopProcess } from "./lib/local-stack.mjs";
import { loadPreset } from "./lib/load-preset-model.mjs";
import { loadTypeScript } from "./lib/load-typescript.mjs";

const origin = "http://127.0.0.1:4312";
const local = localStack();
const admin = createClient(local.apiUrl, local.secretKey, { auth: { persistSession: false } });
const key = randomUUID();
const manager = { "X-Auction-Manager-Key": key };
const suffix = randomUUID().slice(0, 8);
const names = ["Top left banner", "Top right banner", "Middle left", "Middle right", "Bottom left", "Bottom right"];
const artwork = { name: "northline.svg", mimeType: "image/svg+xml", buffer: Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="145" viewBox="0 0 360 145"><rect width="360" height="145" rx="12" fill="#133b34"/><path d="m36 102 42-66 42 66H99L78 68l-21 34Z" fill="#fff4cb"/><text x="132" y="86" font-family="sans-serif" font-size="36" font-weight="bold" fill="#fff4cb">Northline</text></svg>'),
};
const screenshots = process.env.SPOT_SCREENSHOTS;
async function capture(page, name, locator) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await (locator || page).screenshot({ path: `${screenshots}/${name}.jpg`, type: "jpeg", quality: 85, animations: "disabled" });
}

test("shareable spots, preview artwork, and owner conversion counts", { timeout: 240_000 }, async t => {
  const env = { ...localAppEnvironment(local), STRIPE_SECRET_KEY: "sk_test_spot_fixture", NEXT_PUBLIC_SITE_URL: origin, ENABLE_AUTOMATIC_REFUNDS: "0" };
  if (!process.env.SPOT_SKIP_BUILD) await buildLocalApp(env);
  const server = spawn(process.execPath, ["--import", "./scripts/lib/spot-preview-stripe-fixture.mjs",
    "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "4312"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { logs = (logs + chunk).slice(-8000); });
  const ids = [];
  let browser;
  const cleanupPaths = [];
  const photoPaths = [];

  async function fixture(model) {
    const slug = `studio-${model ? "fleet" : "laptop"}-${suffix}`;
    const id = randomUUID();
    const version = randomUUID();
    const title = model ? "Northline studio fleet" : "The studio laptop";
    const table = name => admin.from("ba_dev_" + name);
    const { error } = await table("laptops").insert({
      id, slug, owner_name: "Studio owner", owner_email: "owner@example.test", title,
      tagline: "Sponsor a space on our mobile studio.", story: model ? "A legacy model listing with a real surface and an unplaced spot." :
        "Our laptop travels with the studio team. Each approved brand placement stays on for 12 months.",
      laptop_model: model ? "Tesla Model 3" : "MacBook Pro", goal_cents: 300000,
      small_opening_bid_cents: 7500, medium_opening_bid_cents: 12500, large_opening_bid_cents: 17500,
      min_increment_cents: 1000, auction_closes_at: new Date(Date.now() + 86400000).toISOString(), idempotency_key: version,
      stripe_account_id: "acct_studiofixture", stripe_charges_enabled: true, stripe_payouts_enabled: true,
      manager_key_hash: createHash("sha256").update(key).digest("hex"),
    });
    assert.ifError(error);
    ids.push(id);
    const spots = (model ? ["Driver front door", "Legacy placement"] : names).map((name, i) => ({
      laptop_id: id, position: i + 1, name, size: "L", dimensions: "9 × 5 cm", opening_bid_cents: 17500, min_increment_cents: 1000,
    }));
    if (model) {
      const { root } = await loadPreset("tesla-model-3");
      const { analyzeModelSurface } = loadTypeScript("lib/surface-analysis.ts", { three: THREE });
      const door = analyzeModelSurface(root, "car", "tesla-model-3").placements.find(s => s.region === "Driver front door");
      Object.assign(spots[0], { surface_position: door.position, surface_normal: door.normal });
      assert.ifError((await table("campaign_assets").insert({ laptop_id: id, asset_type: "anything",
        asset_name: "Tesla Model 3", model_storage_path: "preset:tesla-model-3", model_file_name: "tesla-model-3.glb", idempotency_key: version })).error);
    }
    assert.ifError((await table("laptop_spots").insert(spots)).error);
    return { id, slug, title, url: origin + "/" + slug, api: origin + "/api/auctions/" + slug };
  }

  async function counts(f) {
    const response = await fetch(f.api + "/spot-activity", { headers: manager });
    assert.equal(response.status, 200);
    return (await response.json()).spots;
  }

  try {
    for (let i = 0; i < 120; i++) {
      if (server.exitCode !== null) throw new Error(logs);
      try { if ((await fetch(origin + "/manage")).ok) break; } catch { /* starting */ }
      await delay(200);
    }
    const laptop = await fixture(false);
    const model = await fixture(true);
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true,
      args: ["--enable-unsafe-swiftshader"] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const dialog = page.locator("dialog[open]");
    const activity = laptop.api + "/spot-activity";
    const poster = body => fetch(activity, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

    await t.test("canonical, homepage, legacy and invalid public spot IDs", async () => {
      // Keep even the homepage's public event on an isolated fixture.
      await page.route("**/api/auction", async route => route.fulfill({ json: await (await fetch(laptop.api)).json() }));
      await page.goto(origin + "/?spot=2"); await dialog.getByText(names[1]).waitFor();
      await page.unroute("**/api/auction");
      for (const query of ["", "?spot=0", "?spot=99", "?spot=02", "?spot=1&spot=2"]) {
        await page.goto(laptop.url + query);
        await page.getByRole("button", { name: "Preview & share" }).first().waitFor();
        assert.equal(await dialog.count(), 0);
      }
      await page.getByRole("button", { name: "Preview & share" }).nth(1).click();
      await dialog.getByText(names[1]).waitFor();
      await page.goBack(); await dialog.waitFor({ state: "hidden" });
      await page.goForward(); await dialog.getByText(names[1]).waitFor();
      await page.goto(origin + "/laptop/" + laptop.slug + "?spot=2&source=example#top");
      await dialog.getByRole("button", { name: "Copy spot link" }).click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), laptop.url + "?spot=2");
    });

    await t.test("local logo decode, layout, terms, replay and bid handoff", async () => {
      await page.goto(laptop.url + "?spot=2");
      await dialog.getByText("12 months").waitFor();
      const file = dialog.locator("input[type=file]");
      for (const invalid of [
        { name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("text") },
        { name: "bad.png", mimeType: "image/png", buffer: Buffer.from("text") },
        { ...artwork, buffer: Buffer.alloc(2097153) },
      ]) { await file.setInputFiles(invalid); await dialog.getByRole("alert").waitFor(); }
      assert.equal((await counts(laptop))[1].try_ons, 0);
      await file.setInputFiles(artwork); await dialog.getByAltText("Your logo on spot 2").waitFor();
      assert.equal(await dialog.locator('[data-selected=true]').count(), 1);
      await capture(page, "laptop-desktop");
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await dialog.evaluate(el => el.scrollWidth > el.clientWidth), false);
      await capture(page, "laptop-mobile");
      await dialog.getByText("Remove logo").click();
      assert.equal(await dialog.getByAltText("Your logo on spot 2").count(), 0);
      await file.setInputFiles(artwork);
      await dialog.getByAltText("Your logo on spot 2").waitFor();
      await page.reload();
      assert.equal(await dialog.getByAltText("Your logo on spot 2").count(), 0);
      await dialog.locator("input[type=file]").setInputFiles(artwork);
      await dialog.getByAltText("Your logo on spot 2").waitFor();
      await dialog.getByRole("button", { name: "Continue to bid" }).click();
      const form = page.locator(".bid-dialog[open] form");
      assert.equal(await form.locator("input[name=logo]").evaluate(el => el.files[0].name), artwork.name);
      await form.locator("input[name=brandName]").fill("Northline");
      await form.locator("input[name=email]").fill("buyer@example.test");
      const response = page.waitForResponse(r => r.url().endsWith("/bids/checkout"));
      await form.locator("button[type=submit]").click();
      const result = await response;
      assert.equal(result.status(), 201);
      await page.waitForURL(url => url.pathname === "/" + laptop.slug && !url.search);
      const session = await admin.from("ba_dev_laptop_bid_payments").select("stripe_checkout_session_id").eq("laptop_id", laptop.id).single();
      assert.ifError(session.error);
      const confirmation = await fetch(origin + "/api/stripe/checkout/" + session.data.stripe_checkout_session_id + "?auction=" + laptop.slug);
      assert.equal((await confirmation.json()).status, "accepted");
      const payment = await admin.from("ba_dev_laptop_bid_payments").select("status,spot_position,logo_storage_path").eq("laptop_id", laptop.id).single();
      assert.ifError(payment.error); assert.equal(payment.data.spot_position, 2); assert.equal(payment.data.status, "accepted");
      assert.ok(payment.data.logo_storage_path); cleanupPaths.push(payment.data.logo_storage_path);
      const measured = (await counts(laptop))[1];
      assert.deepEqual([measured.opens, measured.try_ons, measured.deposits], [1, 1, 1]);
      await page.goto(laptop.url + "?spot=2"); await dialog.getByText("$185.00", { exact: true }).waitFor();
      await dialog.getByText("$175.00", { exact: true }).waitFor();
    });

    await t.test("3D surface, unplaced legacy spot, missing term, closed bidding", async () => {
      await page.goto(model.url + "?spot=2"); await dialog.getByText("Placement preview unavailable for this listing.").waitFor();
      await dialog.getByText("Ask seller").waitFor();
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(model.url + "?spot=1");
      await dialog.locator("input[type=file]").setInputFiles(artwork);
      await dialog.getByText("Drag to orbit · scroll to zoom").waitFor();
      for (let i = 0; i < 40 && !(await counts(model))[0].try_ons; i++) await delay(200);
      assert.equal((await counts(model))[0].try_ons, 1);
      await capture(page, "model-desktop");
      await dialog.getByRole("button", { name: "Continue to bid" }).click();
      assert.equal(await page.locator("input[name=logo]").evaluate(el => el.files[0].name), artwork.name);
      assert.ifError((await admin.from("ba_dev_laptops").update({ status: "closed" }).eq("id", model.id)).error);
      await page.goto(model.url + "?spot=1");
      assert.equal(await dialog.getByRole("button", { name: "Bidding is closed" }).isDisabled(), true);
    });

    await t.test("published photo rectangle, structured duration and mobile preview", async () => {
      const slug = "studio-photo-" + suffix;
      const buyerEmail = `sponsor-${suffix}@example.test`;
      const rect = { x: 0.45, y: 0.34, width: 0.3, height: 0.17 };
      const fields = new FormData();
      for (const [name, value] of Object.entries({
        slug, title: "The studio laptop", tagline: "Sponsor a space on our studio laptop.",
        story: "The studio team carries this laptop between workshops.", objectName: "Studio laptop",
        assetType: "photo", assetName: "Studio laptop", displayMonths: "6", layoutCount: "1",
        smallOpeningBidCents: "9000", mediumOpeningBidCents: "9000", largeOpeningBidCents: "9000",
        minIncrementCents: "1000", goalCents: "9000", idempotencyKey: randomUUID(),
        auctionClosesAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        spotLayout: JSON.stringify([{ id: 1, name: "Lid panel", size: "M", dimensions: "30% × 17% of photo",
          openingBidCents: 9000, photoRect: rect }]),
      })) fields.set(name, value);
      fields.set("photo", new File([await readFile("public/macbook.webp")], "studio-laptop.webp", { type: "image/webp" }));
      const pub = await fetch(origin + "/api/auctions", { method: "POST", headers: manager, body: fields });
      const publication = await pub.json();
      assert.equal(pub.status, 201, JSON.stringify(publication));
      ids.push(publication.result.auctionId);
      const photo = await admin.from("ba_dev_laptops").select("photo_storage_path").eq("id", publication.result.auctionId).single();
      assert.ifError(photo.error); photoPaths.push(photo.data.photo_storage_path);
      assert.ifError((await admin.from("ba_dev_laptops").update({
        stripe_account_id: "acct_photofixture", stripe_charges_enabled: true, stripe_payouts_enabled: true,
      }).eq("id", publication.result.auctionId)).error);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(origin + "/" + slug + "?spot=1");
      await dialog.getByText("6 months").waitFor();
      await dialog.getByText("$90.00", { exact: true }).first().waitFor();
      await dialog.locator("input[type=file]").setInputFiles(artwork);
      const logo = dialog.getByAltText("Your logo on spot 1");
      await logo.waitFor();
      const bounds = await logo.evaluate(el => {
        const area = el.parentElement.getBoundingClientRect();
        const image = el.parentElement.previousElementSibling.getBoundingClientRect();
        return [(area.x - image.x) / image.width, (area.y - image.y) / image.height, area.width / image.width, area.height / image.height];
      });
      assert.ok(bounds.every((n, i) => Math.abs(n - [rect.x, rect.y, rect.width, rect.height][i]) < 0.001));
      await capture(page, "photo-mobile");
      await dialog.getByRole("button", { name: "Continue to bid" }).click();
      const form = page.locator("form").filter({ has: page.locator("input[name=brandName]") });
      assert.equal(await form.locator("input[name=logo]").evaluate(el => el.files[0].name), artwork.name);
      await form.locator("input[name=brandName]").fill("Northline");
      await form.locator("input[name=email]").fill(buyerEmail);
      const checkout = page.waitForResponse(r => r.url().endsWith("/bids/checkout"));
      await form.locator('button[type=submit]').click();
      const created = await checkout;
      assert.equal(created.status(), 201);
      await page.locator(".payment-notice--accepted").waitFor();
      const row = (await counts({ api: origin + "/api/auctions/" + slug }))[0];
      assert.deepEqual([row.opens, row.try_ons, row.deposits], [1, 1, 1]);
      const api = origin + "/api/auctions/" + slug;
      const closed = await fetch(api + "/manage", { method: "PATCH",
        headers: { ...manager, "Content-Type": "application/json" }, body: JSON.stringify({ status: "closed" }) });
      assert.equal(closed.status, 200);
      const password = randomUUID();
      const account = await admin.auth.admin.createUser({ email: buyerEmail, email_confirm: true, password });
      assert.ifError(account.error);
      try {
        const buyerClient = createClient(local.apiUrl, local.publishableKey, { auth: { persistSession: false } });
        const login = await buyerClient.auth.signInWithPassword({ email: buyerEmail, password });
        assert.ifError(login.error);
        const buyer = { Authorization: "Bearer " + login.data.session.access_token };
        const delivery = api + "/delivery";
        const readDelivery = async () => {
          const response = await fetch(delivery, { headers: buyer });
          assert.equal(response.status, 200);
          return (await response.json()).deliveries[0];
        };
        const item = await readDelivery();
        assert.deepEqual([item.position, item.total, item.deposit], [1, 9000, 1800]);
        const image = await readFile("public/macbook.webp");
        for (const [revision, action, actor, body] of [
          [0, "artwork", buyer, image], [1, "approve", manager], [2, "photo", manager, image], [3, "receive", buyer],
        ]) {
          const result = await fetch(delivery + `?spot=1&revision=${revision}&action=${action}`, {
            method: "POST", headers: { ...actor, ...(body ? { "Content-Type": "image/webp" } : {}) }, body,
          });
          assert.equal(result.status, 200, action);
        }
        assert.ok((await readDelivery()).received_at);
      } finally {
        assert.ifError((await admin.auth.admin.deleteUser(account.data.user.id)).error);
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    });

    await t.test("owner counts, second session, invalid events and inaccessible aggregates", async () => {
      for (const [headers, status] of [[{}, 401], [{ "X-Auction-Manager-Key": randomUUID() }, 404]]) {
        assert.equal((await fetch(activity, { headers })).status, status);
      }
      const event = { spotId: 2, kind: "open", sessionId: randomUUID() };
      assert.equal((await poster({ ...event, kind: "deposit" })).status, 400);
      assert.equal((await poster({ ...event, spotId: 20 })).status, 404);
      assert.equal((await poster({ ...event, sessionId: "invalid" })).status, 400);
      assert.ok((await Promise.all(Array.from({ length: 6 }, () => poster(event)))).every(r => r.status === 204));
      assert.equal((await counts(laptop))[1].opens, 2);
      const anon = createClient(local.apiUrl, local.publishableKey, { auth: { persistSession: false } });
      assert.ok((await anon.rpc("ba_dev_spot_activity_counts", { p_auction: laptop.id })).error);
      assert.ok((await anon.from("ba_dev_spot_activity").select("*")).error);
      await page.evaluate(({ key, slug, title }) => localStorage.setItem("brand-anything-managed-auctions-v2", JSON.stringify([{ slug, title, recoveryCode: key }])),
        { key, slug: laptop.slug, title: laptop.title });
      await page.goto(origin + "/manage");
      await page.getByText("Spot activity", { exact: true }).click();
      const owner = page.locator("article").filter({ hasText: laptop.title });
      const row = owner.getByRole("row", { name: /2 · Top right banner/ });
      await row.waitFor();
      assert.deepEqual(await row.locator("td").allTextContents(), ["2", "1", "1"]);
      await capture(page, "seller-counts", owner);
      const pending = await admin.from("ba_dev_laptop_bid_payments").insert({
        laptop_id: laptop.id, spot_position: 1, bid_amount_cents: 17500, deposit_amount_cents: 3500,
        bidder_name: "Studio", bidder_email: "studio@example.test", idempotency_key: randomUUID(),
      });
      assert.ifError(pending.error);
      assert.equal((await counts(laptop))[0].deposits, 0);
      for (const status of ["refund_pending", "refunded"]) {
        assert.ifError((await admin.from("ba_dev_laptop_bid_payments").update({ status })
          .eq("laptop_id", laptop.id).eq("spot_position", 2)).error);
        assert.equal((await counts(laptop))[1].deposits, 1);
      }
      assert.deepEqual(errors, []);
    });
  } catch (error) { t.diagnostic(logs); throw error; }
  finally {
    await browser?.close();
    // Include objects reserved before an assertion or interrupted navigation.
    if (ids.length) {
      const { data } = await admin.from("ba_dev_laptop_bid_payments").select("logo_storage_path").in("laptop_id", ids);
      for (const p of data ?? []) if (p.logo_storage_path) cleanupPaths.push(p.logo_storage_path);
      assert.ifError((await admin.from("ba_dev_laptops").delete().in("id", ids)).error);
    }
    if (photoPaths.length) assert.ifError((await admin.storage.from("ba_dev_laptop_media").remove(photoPaths)).error);
    if (cleanupPaths.length) assert.ifError((await admin.storage.from("ba_dev_bid_logos").remove([...new Set(cleanupPaths)])).error);
    await stopProcess(server);
  }
});
