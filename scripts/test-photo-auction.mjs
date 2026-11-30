import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { buildLocalApp, localAppEnvironment, stopProcess } from "./lib/local-stack.mjs";

const base = "http://127.0.0.1:4311";
const stack = Object.fromEntries(
  execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    .split("\n")
    .map((line) => /^([A-Z_]+)="(.*)"$/.exec(line))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
assert.equal(new URL(stack.API_URL).hostname, "127.0.0.1");
const local = {
  apiUrl: stack.API_URL,
  secretKey: stack.SECRET_KEY || stack.SERVICE_ROLE_KEY,
  publishableKey: stack.PUBLISHABLE_KEY || stack.ANON_KEY,
};
const admin = createClient(local.apiUrl, local.secretKey, { auth: { persistSession: false } });
const slug = "espresso-photo-" + randomUUID().slice(0, 8);
const accountSlug = "owner-photo-test-" + randomUUID().slice(0, 8);
let accountId;
const legacySlug = "model-photo-test-" + randomUUID().slice(0, 8);
const fixture = resolve("scripts/fixtures/photo-auction/coffee.jpg");
const screenshotDir = process.env.PHOTO_SCREENSHOT_DIR;
const screenshot = async (page, name) => {
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({
      path: resolve(screenshotDir, name + ".jpg"),
      type: "jpeg",
      quality: 87,
      animations: "disabled",
    });
  }
};
await buildLocalApp({ ...localAppEnvironment(local), NEXT_PUBLIC_SITE_URL: base });
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const app = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "4311", "-H", "127.0.0.1"],
  {
    env: {
      ...localAppEnvironment(local),
      NEXT_PUBLIC_SITE_URL: base,
      STRIPE_SECRET_KEY: "sk_test_photo_fixture",
      NODE_OPTIONS:
        "--import=" + new URL("./fixtures/photo-auction/stripe-transport.mjs", import.meta.url).href,
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "";
app.stdout.on("data", (b) => {
  logs += b;
});
app.stderr.on("data", (b) => {
  logs += b;
});

try {
  for (let i = 0; i < 80; i++) {
    assert.equal(app.exitCode, null, "test server must own port 4311");
    try {
      if ((await fetch(base + "/sell/photo")).ok) break;
    } catch {}
    await delay(250);
  }
  const seller = await browser.newPage({ viewport: { width: 1360, height: 1070 } });
  await seller.addInitScript(() => {
    const send = window.fetch;
    window.fetch = (url, init) => {
      if (url === "/api/auctions" && init?.body instanceof FormData) {
        window.photoPublicationFields = [...init.body].filter(([, value]) => typeof value === "string");
      }
      return send(url, init);
    };
  });
  await seller.goto(base + "/sell");
  await seller.getByRole("link", { name: /Sell space from a photo/ }).click();
  const fileInput = seller.locator("input[type=file]");
  await fileInput.setInputFiles({
    name: "invalid.png",
    mimeType: "image/png",
    buffer: Buffer.from("invalid"),
  });
  await seller.getByRole("alert").filter({ hasText: "readable" }).waitFor();
  await fileInput.setInputFiles(fixture);
  const image = seller.getByAltText("Object being listed");
  await image.waitFor();
  await seller.getByRole("button", { name: "Add placement" }).click();
  await seller.getByRole("button", { name: "Remove placement" }).click();
  const bounds = await image.boundingBox();
  async function draw(x, y, w, h) {
    await seller.mouse.move(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
    await seller.mouse.down();
    await seller.mouse.move(bounds.x + bounds.width * (x + w), bounds.y + bounds.height * (y + h), {
      steps: 6,
    });
    await seller.mouse.up();
  }
  await draw(0.35, 0.49, 0.23, 0.09);
  await seller.getByLabel("Placement name").fill("Cup front");
  await seller.getByLabel("Opening bid").fill("80");
  await draw(0.17, 0.55, 0.11, 0.15);
  await seller.getByLabel("Placement name").fill("Saucer rim");
  await seller.getByLabel("Opening bid").fill("120.50");
  await seller.getByLabel("Object name").fill("Espresso cup and saucer");
  await seller.getByLabel("Auction title").fill("Sponsor our espresso service.");
  await seller.getByLabel("Auction address").fill(slug);
  await seller
    .getByLabel("Where will it be seen?")
    .fill("The cup and saucer are displayed at our espresso bar during daily service.");
  await seller.getByLabel("Display duration").selectOption("6");
  await screenshot(seller, "seller-desktop");
  const responseWait = seller.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/auctions",
  );
  await seller.getByRole("button", { name: "Publish auction" }).click();
  const publication = await responseWait;
  assert.equal(publication.status(), 201, await publication.text());
  const { snapshot, result } = await publication.json();
  assert.equal(snapshot.campaign.assetType, "photo");
  assert.equal(snapshot.campaign.displayMonths, 6);
  assert.deepEqual(
    snapshot.spots.map((s) => [s.id, s.name, s.minBid]),
    [
      [1, "Cup front", 80],
      [2, "Saucer rim", 120.5],
    ],
  );
  const privatePhoto = await fetch(snapshot.campaign.photoUrl);
  assert.equal(privatePhoto.status, 200);
  assert.equal(privatePhoto.headers.get("content-type"), "image/webp");
  const row = await admin
    .from("ba_dev_laptops")
    .select("spot_layout,publish_parameters,photo_storage_path")
    .eq("id", result.auctionId)
    .single();
  assert.ifError(row.error);
  assert.deepEqual(
    snapshot.spots.map((s) => s.photoRect),
    row.data.spot_layout.map((s) => s.photoRect),
  );
  await seller.getByRole("link", { name: "View public auction" }).waitFor();
  const managerCode = await seller.evaluate(
    () => JSON.parse(localStorage.getItem("brand-anything-managed-auctions-v2"))[0].recoveryCode,
  );

  // Replay the actual submitted fields and media to verify the content-addressed upload and atomic retry.
  const original = new FormData();
  for (const [key, value] of await seller.evaluate(() => window.photoPublicationFields))
    original.append(key, value);
  original.append("photo", new Blob([await readFile(fixture)], { type: "image/jpeg" }), "coffee.jpg");
  async function publishMutation(mutate, credentials = true) {
    const form = new FormData();
    for (const [k, v] of original) form.append(k, v);
    mutate(form);
    return fetch(base + "/api/auctions", {
      method: "POST",
      body: form,
      headers: credentials ? { "X-Auction-Manager-Key": managerCode } : {},
    });
  }
  assert.equal((await publishMutation(() => {})).status, 200);
  assert.equal((await publishMutation((f) => f.set("displayMonths", "12"))).status, 409);
  assert.equal((await publishMutation(() => {}, false)).status, 401);
  for (const mutate of [
    (f) => f.delete("photo"),
    (f) => f.append("photo", f.get("photo")),
    (f) => f.set("photo", new Blob(["bad"], { type: "image/jpeg" }), "bad.jpg"),
    (f) => f.set("displayMonths", "2"),
    (f) => f.set("spotLayout", "[]"),
    (f) => f.set("slug", "sell"),
    (f) => f.set("layoutCount", "21"),
    (f) =>
      f.set("photo", new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: "image/png" }), "large.png"),
    ...[
      (s) => {
        s[0].photoRect.width = 2;
      },
      (s) => {
        s[1].photoRect = s[0].photoRect;
      },
      (s) => {
        s[1].openingBidCents = 1;
      },
    ].map((fn) => (f) => {
      const layout = JSON.parse(f.get("spotLayout"));
      fn(layout);
      f.set("spotLayout", JSON.stringify(layout));
    }),
  ])
    assert.equal((await publishMutation(mutate)).status, 400);
  const repair = await admin.rpc("ba_dev_manage_owned_auction", {
    p_slug: slug,
    p_owner_user_id: null,
    p_manager_key_hashes: [
      (await admin.from("ba_dev_laptops").select("manager_key_hash").eq("id", result.auctionId).single()).data
        .manager_key_hash,
    ],
    p_action: "model",
    p_model: {
      expectedAssetVersion: snapshot.campaign.assetVersion,
      assetName: "Other",
      modelStoragePath: "preset:tesla-model-3",
      modelFileName: "tesla-model-3.glb",
      idempotencyKey: randomUUID(),
    },
  });
  assert.equal(repair.error?.message, "auction_photo_layout_requires_photo");
  console.log(
    "Publication, private Storage, exact replay, changed replay, authorization and invalid inputs passed.",
  );

  const api = () => fetch(base + "/api/auctions/" + slug).then((r) => r.json());
  const visitor = await browser.newPage({ viewport: { width: 1360, height: 950 } });
  await visitor.goto(base + "/" + slug);
  assert.equal(await visitor.locator("input[name=brandName]").count(), 0);
  const ready = await admin
    .from("ba_dev_laptops")
    .update({
      stripe_account_id: "acct_photoFixture",
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
    })
    .eq("id", result.auctionId);
  assert.ifError(ready.error);
  await visitor.goto(base + "/" + slug + "?spot=2");
  await visitor.getByRole("dialog").getByRole("heading", { name: "Saucer rim" }).waitFor();
  await visitor.keyboard.press("Escape");
  assert.equal(
    await visitor.getByRole("button", { name: "Spot 2, Saucer rim" }).getAttribute("aria-pressed"),
    "true",
  );
  await visitor.goto(base + "/" + slug + "?spot=999");
  assert.equal(
    await visitor.getByRole("button", { name: "Spot 1, Cup front" }).getAttribute("aria-pressed"),
    "true",
  );
  const selectSecond = () => visitor.getByRole("button", { name: "Spot 2, Saucer rim" }).click();
  await selectSecond();
  assert.equal(await visitor.locator("form input[type=number]").inputValue(), "120.5");
  await screenshot(visitor, "public-desktop");
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  await mobile.goto(base + "/laptop/" + slug);
  await mobile.getByRole("button", { name: "Spot 2, Saucer rim" }).tap();
  const actual = await mobile.getByRole("button", { name: "Spot 2, Saucer rim" }).boundingBox();
  const photo = await mobile.getByAltText("Espresso cup and saucer", { exact: true }).boundingBox();
  const rect = snapshot.spots[1].photoRect;
  for (const [a, b] of [
    [actual.x, photo.x + photo.width * rect.x],
    [actual.y, photo.y + photo.height * rect.y],
    [actual.width, photo.width * rect.width],
    [actual.height, photo.height * rect.height],
  ])
    assert.ok(Math.abs(a - b) < 1);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await screenshot(mobile, "public-mobile");
  await mobile.goto(base + "/sell/photo");
  await mobile.locator("input[type=file]").setInputFiles(fixture);
  const mobilePhoto = mobile.getByAltText("Object being listed");
  await mobilePhoto.scrollIntoViewIfNeeded();
  const mb = await mobilePhoto.boundingBox();
  const cdp = await mobile.context().newCDPSession(mobile);
  for (const [type, points] of [
    ["touchStart", [[0.35, 0.49]]],
    ["touchMove", [[0.58, 0.58]]],
    ["touchEnd", []],
  ]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y]) => ({ x: mb.x + mb.width * x, y: mb.y + mb.height * y })),
    });
  }
  await mobile.getByRole("button", { name: "Spot 1, Placement 1" }).waitFor();
  await screenshot(mobile, "seller-mobile");
  await mobile.locator("input[type=file]").setInputFiles(fixture);
  await mobile.getByRole("button", { name: "Spot 1, Placement 1" }).waitFor({ state: "detached" });
  await visitor.locator("input[name=brandName]").fill("Sample Roasters");
  await visitor.locator("input[name=email]").fill("roaster@example.test");
  await visitor
    .locator("input[name=logo]")
    .setInputFiles({
      name: "sample-roasters.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 32"><rect width="60" height="32" rx="4" fill="#fff8dd"/><text x="30" y="22" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="bold" fill="#352916">ROAST</text></svg>',
      ),
    });
  if (screenshotDir)
    await visitor
      .locator("form")
      .screenshot({ path: resolve(screenshotDir, "bid-form.jpg"), type: "jpeg", quality: 87 });
  const checkoutWait = visitor.waitForResponse((r) => r.url().endsWith("/bids/checkout"));
  await visitor.locator("form button[type=submit]").click();
  const checkout = await checkoutWait;
  assert.equal(checkout.status(), 201);
  const payment = await admin
    .from("ba_dev_laptop_bid_payments")
    .select("deposit_amount_cents,bid_amount_cents,spot_position")
    .eq("laptop_id", result.auctionId)
    .single();
  assert.ifError(payment.error);
  assert.deepEqual(payment.data, { deposit_amount_cents: 2410, bid_amount_cents: 12050, spot_position: 2 });
  await visitor.waitForFunction(
    () => !location.search.includes("session_id") && document.body.innerText.includes("Sample Roasters"),
    null,
    { timeout: 35000 },
  );
  const paid = await api();
  assert.equal(paid.spots[0].bids, 0);
  assert.equal(paid.spots[1].holder, "Sample Roasters");
  assert.equal(paid.spots[1].bid, 120.5);
  assert.equal(paid.spots[1].minBid, 130.5);
  assert.equal(paid.history[0].spot, 2);
  await visitor.reload();
  await visitor.getByRole("button", { name: "Spot 2, Saucer rim" }).locator("img").waitFor();
  await screenshot(visitor, "winning-placement");
  console.log(
    "Mobile geometry, public routes, disconnected seller, reservation, deposit, acceptance, history and artwork passed.",
  );

  const close = await fetch(base + "/api/auctions/" + slug + "/manage", {
    method: "PATCH",
    headers: { "content-type": "application/json", "X-Auction-Manager-Key": managerCode },
    body: JSON.stringify({ status: "closed" }),
  });
  assert.equal(close.status, 200);
  await visitor.reload();
  assert.equal(await visitor.locator("input[name=brandName]").count(), 0);
  assert.equal((await api()).spots[1].holder, "Sample Roasters");
  const legacy = await publishMutation((f) => {
    f.delete("photo");
    f.delete("displayMonths");
    f.set("assetType", "anything");
    f.set("assetName", "Model 3");
    f.set("presetModelId", "tesla-model-3");
    f.set("idempotencyKey", randomUUID());
    f.set("slug", legacySlug);
    f.set("layoutCount", "1");
    f.set(
      "spotLayout",
      JSON.stringify([
        {
          id: 1,
          name: "Hood",
          size: "M",
          dimensions: "Medium panel · Medium surface preview",
          openingBidCents: 8000,
          position: [0, 1, 0],
          normal: [0, 1, 0],
        },
      ]),
    );
  });
  assert.equal(legacy.status, 201, await legacy.clone().text());
  assert.match((await legacy.json()).snapshot.campaign.modelUrl, /tesla-model-3.glb$/);
  await visitor.goto(base + "/" + legacySlug);
  await visitor.locator("canvas").first().waitFor({ timeout: 30000 });
  const existingLaptop = await fetch(base + "/api/auctions/brand-my-mac").then((r) => r.json());
  assert.equal(existingLaptop.campaign.assetType, "laptop");
  console.log("Legacy laptop and 3D picture-independent rendering passed.");

  const email = accountSlug + "@example.test";
  const password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(user.error);
  accountId = user.data.user.id;
  const auth = createClient(local.apiUrl, local.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await auth.auth.signInWithPassword({ email, password });
  assert.ifError(login.error);
  const owner = await browser.newPage();
  const storageKey = "sb-" + new URL(local.apiUrl).hostname.split(".")[0] + "-auth-token";
  await owner.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), {
    key: storageKey,
    session: login.data.session,
  });
  await owner.goto(base + "/sell/photo");
  await owner.locator("input[type=file]").setInputFiles(fixture);
  await owner.getByRole("button", { name: "Add placement" }).click();
  await owner.getByLabel("Object name").fill("Signed-in cup");
  await owner.getByLabel("Auction title").fill("Local account auction");
  await owner.getByLabel("Auction address").fill(accountSlug);
  await owner.getByLabel("Where will it be seen?").fill("Visible in the studio during daily service.");
  const authenticatedPublication = owner.waitForResponse(
    (r) => r.url().endsWith("/api/auctions") && r.request().method() === "POST",
  );
  await owner.getByRole("button", { name: "Publish auction" }).click();
  assert.equal((await authenticatedPublication).status(), 201);
  const owned = await admin
    .from("ba_dev_laptops")
    .select("owner_user_id,manager_key_hash")
    .eq("slug", accountSlug)
    .single();
  assert.ifError(owned.error);
  assert.deepEqual(owned.data, { owner_user_id: accountId, manager_key_hash: null });
  console.log("Signed-in seller ownership verified.");
} catch (error) {
  console.error(logs.replace(/token=[^\s&]+/g, "token=[redacted]").slice(-5500));
  throw error;
} finally {
  await browser.close();
  for (const fixtureSlug of [slug, legacySlug, accountSlug]) {
    for (const [bucket, dir] of [
      ["ba_dev_laptop_media", fixtureSlug],
      ["ba_dev_bid_logos", `auctions/${fixtureSlug}/2`],
    ]) {
      const listed = await admin.storage.from(bucket).list(dir);
      if (listed.data?.length)
        await admin.storage.from(bucket).remove(listed.data.map((o) => dir + "/" + o.name));
    }
    const deleted = await admin.from("ba_dev_laptops").delete().eq("slug", fixtureSlug);
    assert.ifError(deleted.error);
  }
  if (accountId) assert.ifError((await admin.auth.admin.deleteUser(accountId)).error);
  await stopProcess(app);
}
