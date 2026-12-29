import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import testApi from "./test-api.cjs";
import { chromium } from "playwright-core";

const site = "http://127.0.0.1:4173/travel/";
let browser;

before(async () => {
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" });
});
after(async () => browser?.close());

// Keep each test isolated from personal browser data, external assets and the real API.
async function openPage(t, file, { mobile = false, account, apiOrigin = "", browserKey = "" } = {}) {
  const page = await browser.newPage({
    timezoneId: "Asia/Bangkok",
    viewport: mobile ? { width: 375, height: 812 } : { width: 1366, height: 850 },
    reducedMotion: "reduce"
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(4000);
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === apiOrigin && url.pathname.startsWith("/api/")) return route.fulfill({ response: await route.fetch() });
    if (url.pathname.startsWith("/api/")) {
      if (account) return account(route, url);
      return route.fulfill({ status: 401, json: { error: "Signed out" } });
    }
    if (!url.href.startsWith(site)) return route.abort();
    if (url.pathname.endsWith("/map-config.json")) return route.fulfill({ json: { browserKey } });
    const path = new URL("../dist/" + url.pathname.slice("/travel/".length), import.meta.url);
    if (path.pathname.endsWith(".html")) {
      const html = await readFile(path, "utf8");
      return route.fulfill({ contentType: "text/html", body: html.replace(/name="auth-api-origin" content="[^"]*"/, `name="auth-api-origin" content="${apiOrigin}"`) });
    }
    return route.fulfill({ path: decodeURIComponent(path.pathname) });
  });
  await page.goto(site + file);
  return page;
}

test("planner follows destination, preserves edits on reopen and clears old meals on a new trip", async t => {
  const page = await openPage(t, "index.html");
  await page.click('[data-destination="Phuket"]');
  const morning = page.locator('[data-itinerary-slot="morning"]').first();
  assert.match(await morning.inputValue(), /Old Phuket Town/);
  await page.click('[data-step="itinerary"]');
  await morning.fill("Meet friends");
  await page.click('[data-step="stay"]');
  await page.selectOption("#hotel-choice", "own");
  await page.click('[data-step="meals"]');
  await page.click("#add-meal");
  await page.keyboard.press("Escape");
  await page.click('[data-destination="Phuket"]');
  assert.equal(await morning.inputValue(), "Meet friends");
  assert.equal(await page.inputValue("#hotel-choice"), "own");
  await page.keyboard.press("Escape");
  await page.selectOption("#quick-destination", "Krabi");
  await page.selectOption("#quick-style", "Family explorer");
  await page.click(".finder-submit");
  assert.match(await morning.inputValue(), /Railay Beach/);
  assert.match(await page.locator('[data-itinerary-slot="evening"]').first().inputValue(), /family/);
  assert.equal(await page.locator("[data-remove-meal]").count(), 0);
});

test("optional fields cannot block checkout when hidden or leave a partial meal budget", async t => {
  const page = await openPage(t, "index.html");
  await page.click(".finder-submit");
  await page.selectOption("#planner-duration", "custom");
  await page.fill("#custom-days", "31");
  await page.selectOption("#planner-duration", "3");
  await page.click('[data-step="stay"]');
  await page.selectOption("#transport-choice", "car");
  await page.fill("#vehicle-count", "13");
  await page.selectOption("#transport-choice", "none");
  await page.click('[data-step="budget"]');
  await page.fill("#trip-budget-min", "1000");
  await page.fill("#trip-budget-max", "80000");
  await page.click('[data-step="meals"]');
  await page.fill("#meal-budget-min", "500");
  assert.equal(await page.isDisabled("#review-trip-button"), true);
  await page.fill("#meal-budget-min", "");
  await page.click('[data-step="stay"]');
  await page.fill("#room-count", "3");
  await page.click('[data-step="budget"]');
  await page.click("#apply-budget");
  assert.equal(await page.inputValue("#room-count"), "3");
  assert.ok((await page.textContent("#budget-spend")).includes(await page.textContent("#estimate-total")));
  assert.deepEqual(await page.locator("#planner-form :invalid").evaluateAll(fields => fields.map(el => el.id)), []);
  await page.click('[data-step="itinerary"]');
  await page.click("#review-trip-button");
  await page.click("#fill-test-card");
  await page.click("#demo-payment");
  assert.equal(await page.inputValue("#card-number"), "");
  assert.equal(await page.getAttribute("#planner-modal", "aria-hidden"), "true");
});

test("admin search keeps focus, filters clear together and Bangkok travel dates are inclusive", async t => {
  const page = await openPage(t, "admin.html");
  await page.click("[data-dismiss-notice]");
  assert.equal(await page.isVisible(".notice-banner"), false);
  await page.focus("#global-search");
  await page.keyboard.type("Maya");
  assert.equal(await page.inputValue("#global-search"), "Maya");
  assert.equal(await page.locator("#all-bookings-body tr").count(), 1);
  await page.click("#clear-booking-filters");
  assert.equal(await page.inputValue("#global-search"), "");
  await page.selectOption("#booking-status-filter", "Cancelled");
  await page.click("#new-booking-button");
  await page.fill("#new-guest-name", "Example Guest");
  await page.fill("#new-guest-email", "demo@example.test");
  await page.fill("#new-start-date", "2098-12-31");
  await page.click('#new-booking-form [type="submit"]');
  const row = page.locator("#all-bookings-body tr").filter({ hasText: "Example Guest" });
  await row.locator("[data-view-booking]").click();
  assert.match(await page.textContent("#drawer-content"), /31 Dec 2098 – 2 Jan 2099/);
  await page.selectOption("#drawer-content select", "Confirmed");
  await page.keyboard.press("Escape");
  await page.reload();
  await page.click('[data-section="bookings"]');
  assert.equal(await row.locator("select").inputValue(), "Confirmed");
});

test("account modal uses the local host and keeps navigation in sync with login and logout", async t => {
  const requests = [];
  const page = await openPage(t, "index.html", { account(route, url) {
    requests.push(url);
    if (url.pathname === "/api/trips") return route.fulfill({ json: { trips: [] } });
    if (url.pathname.endsWith("/me")) return route.fulfill({ status: 401, json: { error: "Signed out" } });
    return route.fulfill({ json: { user: { id: "test-user", name: "Example", email: "demo@example.test" } } });
  }});
  const button = page.locator('header .account-trigger:visible').first();
  await button.click();
  await page.fill('#signin-form [name="email"]', "demo@example.test");
  await page.fill('#signin-form [name="password"]', "demo-password");
  await page.click('#signin-form [type="submit"]');
  await page.waitForSelector("#account-modal.open", { state: "detached" });
  assert.equal(requests.at(-1).origin, "http://127.0.0.1:5001");
  assert.equal(await button.textContent(), "Example");
  await page.locator(".lang-toggle:visible").first().click();
  assert.equal(await button.textContent(), "Example");
  await button.click();
  await page.click("[data-auth-logout]");
  await page.waitForSelector("#signin-form");
  assert.equal(await button.textContent(), "เข้าสู่ระบบ");
  assert.equal(await page.isVisible("#signup-form"), false);
});

test("a guest can sign up mid-plan, save, sign back in, edit, request and delete a trip", async t => {
  const api = await testApi.startTestApi();
  t.after(api.close);
  const page = await openPage(t, "index.html", { apiOrigin: api.origin });
  const header = page.locator(".nav-actions .account-trigger");
  const save = page.locator("[data-save-trip]").first();
  const morning = page.locator('[data-itinerary-slot="morning"]').first();
  const email = "sample@example.test";
  const password = "sample-password";
  await page.click('[data-destination="Phuket"]');
  await page.selectOption("#planner-duration", "custom");
  await page.fill("#custom-days", "4");
  await page.fill("#senior-count", "1");
  await page.click("#arrival-options summary");
  await page.fill("#accessibility-notes", "Quiet hotel");
  await page.click('[data-step="stay"]');
  await page.selectOption("#hotel-choice", "budget-2");
  await page.fill("#room-count", "3");
  await page.selectOption("#transport-choice", "driver");
  await page.selectOption("#vehicle-type", "Van");
  await page.selectOption("#vehicle-model", { index: 1 });
  const model = await page.inputValue("#vehicle-model");
  await page.fill("#vehicle-count", "2");
  await page.click('[data-step="meals"]');
  await page.fill("#restaurant-name", "Harbour cafe");
  await page.click("#add-meal");
  await page.click('[data-step="itinerary"]');
  await morning.fill("Meet at the pier");
  const total = await page.textContent("#estimate-total");
  await save.click();
  await page.waitForSelector("#signin-form");
  await page.keyboard.press("Escape");
  assert.equal(await morning.inputValue(), "Meet at the pier");
  assert.equal(await page.isVisible("#planner-form"), true);
  await save.click();
  await page.click('[data-account-tab="signup"]');
  await page.fill("#signup-name", "Sample Traveler");
  await page.fill('#signup-form [name="email"]', email);
  await page.fill('#signup-form [name="password"]', password);
  await page.fill('#signup-form [name="confirmPassword"]', password);
  await page.click('#signup-form [type="submit"]');
  await page.waitForSelector("#open-saved-trips");
  await page.click("#open-saved-trips");
  await page.waitForSelector(".trip-card");
  assert.match(await page.textContent(".trip-card"), /Phuket/);
  await page.click("[data-auth-logout]");
  await page.waitForSelector("#signin-form");
  assert.equal(await page.inputValue("#accessibility-notes"), "");
  assert.equal(await page.locator(".trip-card").count(), 0);
  await page.reload();
  await header.click();
  await page.fill('#signin-form [name="email"]', email);
  await page.fill('#signin-form [name="password"]', password);
  await page.click('#signin-form [type="submit"]');
  await page.waitForSelector("#account-modal.open", { state: "detached" });
  await header.click();
  await page.getByRole("button", { name: "Edit trip" }).click();
  await page.waitForSelector("#planner-form");
  assert.equal(await page.inputValue("#planner-destination"), "Phuket");
  assert.equal(await page.inputValue("#custom-days"), "4");
  assert.equal(await page.inputValue("#senior-count"), "1");
  assert.equal(await page.inputValue("#hotel-choice"), "budget-2");
  assert.equal(await page.inputValue("#room-count"), "3");
  assert.equal(await page.inputValue("#vehicle-model"), model);
  assert.equal(await page.inputValue("#vehicle-count"), "2");
  assert.equal(await page.inputValue("#accessibility-notes"), "Quiet hotel");
  assert.match(await page.textContent("#meal-plan-list"), /Harbour cafe/);
  assert.equal(await morning.inputValue(), "Meet at the pier");
  assert.equal(await page.textContent("#estimate-total"), total);
  await page.click('[data-step="budget"]');
  await page.fill("#trip-budget-min", "1000");
  await page.fill("#trip-budget-max", "150000");
  await page.click('[data-step="itinerary"]');
  await morning.fill("Edited itinerary");
  const updated = page.waitForResponse(response => response.request().method() === "PUT");
  await save.click();
  assert.equal((await updated).status(), 200);
  await page.click("#review-trip-button");
  await page.click("#fill-test-card");
  const request = page.waitForRequest(req => req.url().endsWith("/trips/requests") && req.method() === "POST");
  await page.click("#save-request");
  assert.doesNotMatch((await request).postData(), /4242|cardNumber|cvc/i);
  await page.waitForSelector(".booking-status");
  assert.equal(await page.textContent(".booking-status"), "Pending");
  await page.click(".trip-card summary");
  await page.locator(".trip-card details").getByText(/Edited itinerary/).waitFor();
  page.on("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Cancel request" }).click();
  await page.waitForSelector(".booking-status.cancelled");
  await page.click('[data-view="trips"]');
  await page.waitForSelector(".trip-card");
  assert.equal(await page.locator(".trip-card").count(), 1);
  await page.getByRole("button", { name: "Edit trip" }).click();
  await page.waitForSelector("#planner-form");
  assert.equal(await morning.inputValue(), "Edited itinerary");
  assert.equal(await page.inputValue("#trip-budget-max"), "150000");
  await page.click("#open-saved-trips");
  await page.getByRole("button", { name: "Delete" }).click();
  await page.waitForSelector(".library-empty");
  await page.click("#new-trip");
  assert.equal(await page.inputValue("#accessibility-notes"), "");
  assert.equal(await page.inputValue("#trip-budget-max"), "");
});

test("mobile profile, password change and saved trip in Thai", async t => {
  const api = await testApi.startTestApi();
  t.after(api.close);
  const page = await openPage(t, "signup.html", { apiOrigin: api.origin, mobile: true });
  await page.fill('[name="name"]', "Traveler");
  await page.fill('[name="email"]', "mobile@example.test");
  await page.fill('[name="password"]', "mobile-password");
  await page.fill('[name="confirmPassword"]', "mobile-password");
  await page.click('button[type="submit"]');
  await page.waitForURL(site + "index.html");
  await page.click(".menu-toggle");
  await page.click(".mobile-nav-actions .lang-toggle");
  await page.getByRole("button", { name: "Traveler" }).click();
  await page.waitForSelector(".library-empty");
  assert.equal(await page.textContent('[data-view="trips"]'), "ทริปของฉัน");
  await page.click('[data-view="profile"]');
  await page.fill("#profile-name", "New Traveler");
  await page.click('#profile-form [type="submit"]');
  await page.waitForSelector("#profile-form .is-success");
  assert.equal(await page.textContent("#traveler-name"), "New Traveler");
  await page.fill('[name="currentPassword"]', "mobile-password");
  await page.fill('[name="newPassword"]', "changed-password");
  await page.fill('#password-form [name="confirmPassword"]', "changed-password");
  await page.click('#password-form [type="submit"]');
  await page.waitForSelector("#password-form .is-success");
  await page.click('[data-view="trips"]');
  await page.click("#new-trip");
  await page.waitForSelector("#planner-form");
  assert.ok(await page.locator(".planner-modal").evaluate(node => node.scrollWidth <= node.clientWidth));
  await page.locator("[data-save-trip]").first().click();
  await page.click("#open-saved-trips");
  await page.waitForSelector(".trip-card");
  assert.ok(await page.locator(".account-modal").evaluate(node => node.scrollWidth <= node.clientWidth));
  assert.equal(await page.textContent(".trip-card h4"), "Bangkok");
});

test("an expired session recovers a long itinerary only after signing back in", async t => {
  const api = await testApi.startTestApi();
  t.after(api.close);
  const page = await openPage(t, "index.html", { apiOrigin: api.origin });
  await page.locator(".nav-actions .account-trigger").click();
  await page.click('[data-account-tab="signup"]');
  await page.fill("#signup-name", "Test Traveler");
  await page.fill('#signup-form [name="email"]', "expiry@example.test");
  await page.fill('#signup-form [name="password"]', "sample-password");
  await page.fill('#signup-form [name="confirmPassword"]', "sample-password");
  await page.click('#signup-form [type="submit"]');
  await page.waitForSelector("#account-modal.open", { state: "detached" });
  await page.click(".finder-submit");
  await page.selectOption("#planner-duration", "custom");
  await page.fill("#custom-days", "30");
  await page.click('[data-step="itinerary"]');
  await page.locator("#trip-days button").last().click();
  await page.fill("#special-request", "Sample request");
  const lastSlot = page.locator('[data-itinerary-slot="evening"]').last();
  await lastSlot.fill("Visit the night market");
  await page.context().clearCookies();
  await page.locator("[data-save-trip]").first().click();
  await page.waitForSelector("#signin-form");
  assert.equal(await page.inputValue("#special-request"), "");
  await page.fill('#signin-form [name="email"]', "expiry@example.test");
  await page.fill('#signin-form [name="password"]', "sample-password");
  await page.click('#signin-form [type="submit"]');
  await page.waitForSelector("#planner-form");
  assert.equal(await page.inputValue("#special-request"), "Sample request");
  assert.equal(await lastSlot.inputValue(), "Visit the night market");
  await page.locator("[data-save-trip]").last().click();
  await page.click("#open-saved-trips");
  await page.getByRole("button", { name: "Edit trip" }).click();
  await page.waitForSelector("#planner-form");
  assert.equal(await page.inputValue("#custom-days"), "30");
  assert.equal(await lastSlot.inputValue(), "Visit the night market");
});

test("map search, routing from another place, and adding a stop and a meal to the planner", async t => {
  const page = await openPage(t, "index.html");
  const routes = [];
  await page.route("https://routing.openstreetmap.de/**", route => {
    routes.push(route.request().url());
    return route.fulfill({ json: { code: "Ok", routes: [{ distance: 2025.7, duration: 1620,
      geometry: { type: "LineString", coordinates: [[100.50473, 13.75252], [100.498, 13.75], [100.49179, 13.74957]] } }] } });
  });
  await page.click('.explore-strip [data-explore="food"]');
  await page.fill("#place-search", "Jay Fai");
  await page.locator(".place-row").filter({ hasText: "Raan Jay Fai" }).click();
  assert.match(await page.textContent("#place-facts"), /07:00/);
  await page.click("#start-here");
  await page.click('[data-category-map="sights"]');
  await page.fill("#place-search", "Grand Palace");
  await page.locator("#place-map .leaflet-marker-icon[title='Grand Palace']").click();
  await page.waitForSelector("#place-info h3");
  assert.match(await page.textContent("#place-facts"), /08:30/);
  assert.match(await page.textContent("#place-info"), /พระบรมมหาราชวัง/);
  await page.click("#get-route");
  await page.selectOption("#route-mode", "foot");
  assert.equal(routes.length, 0);
  await page.click("#draw-route");
  await page.waitForSelector("#route-summary");
  assert.match(routes[0], /routed-foot\/route\/v1\/driving\/100\.50473\d,13\.75253\d;100\.491792,13\.749571/);
  assert.match(await page.textContent("#route-summary"), /2\.0 km.*27 min/);
  await page.click('[data-map-language="th"]');
  assert.match(await page.textContent("#route-summary"), /2\.0 กม.*27 นาที/);
  await page.click('[data-map-language="en"]');
  assert.equal(routes.length, 1);
  assert.equal(await page.locator("#place-map path.leaflet-interactive").count(), 1);
  const directions = new URL(await page.getAttribute("#navigate", "href"));
  assert.equal(directions.searchParams.get("destination"), "13.749571,100.491792");
  assert.equal(directions.searchParams.get("travelmode"), "walking");
  await page.click("#plan-place");
  await page.selectOption("#stop-day", "2");
  await page.selectOption("#stop-time", "afternoon");
  await page.click("#add-stop");
  const stop = '[data-itinerary-day="2"][data-itinerary-slot="afternoon"]';
  assert.equal(await page.inputValue(stop), "Grand Palace");
  assert.ok(await page.isVisible(stop));
  await page.click('[data-step="meals"]');
  await page.click('.meal-planner [data-explore="food"]');
  assert.ok(await page.isDisabled("#explore-destination"));
  await page.fill("#place-search", "เจ๊ไฝ");
  await page.locator(".place-row").filter({ hasText: "Raan Jay Fai" }).click();
  await page.click("#plan-place");
  await page.selectOption("#stop-day", "2");
  await page.selectOption("#stop-time", "Dinner");
  await page.click("#add-stop");
  assert.match(await page.textContent("#meal-plan-list"), /Day 2 · Dinner.*Raan Jay Fai/);
  assert.ok(await page.isVisible("#meal-plan-list"));
  assert.equal(await page.inputValue(stop), "Grand Palace");
  await page.click('[data-step="itinerary"]');
  await page.click('.itinerary-builder [data-explore]');
  await page.keyboard.press("Escape");
  await page.waitForSelector("#explore", { state: "hidden" });
  assert.equal(await page.isVisible("#planner-form"), true);
  assert.equal(await page.inputValue(stop), "Grand Palace");
});

test("mobile map changes destination, handles unavailable location, tiles and directions", async t => {
  const page = await openPage(t, "index.html", { mobile: true });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition(_success, denied) { denied(); } }
    });
  });
  await page.click(".menu-toggle");
  await page.click(".mobile-nav-actions .lang-toggle");
  await page.click(".nav-map");
  await page.selectOption("#explore-destination", "Phuket");
  await page.fill("#place-search", "wat chalong");
  await page.waitForSelector(".place-row");
  await page.locator(".place-row").first().click();
  await page.waitForSelector("#map-notice");
  assert.match(await page.textContent("#place-info"), /ภูเก็ต|Phuket/);
  await page.click("#get-route");
  await page.click("#use-location");
  assert.match(await page.textContent("#route-message"), /หาตำแหน่งไม่ได้/);
  await page.click("#pick-start");
  await page.locator("#place-map").click({ position: { x: 75, y: 100 } });
  await page.click("#draw-route");
  await page.locator("#route-message").filter({ hasText: "Google Maps" }).waitFor();
  assert.ok(await page.isHidden("#route-summary"));
  assert.match(await page.getAttribute("#navigate", "href"), /maps\/dir/);
  assert.ok(await page.locator("#explore").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.click("#back-to-results");
  await page.fill("#place-search", "missing place xyz");
  assert.match(await page.textContent("#place-results"), /ไม่พบสถานที่/);
  await page.fill("#place-search", "Kata Beach");
  await page.locator(".place-row").first().waitFor();
  await page.click("#explore-close");
});

test("English map style prefers English and Latin names and preserves highway shield numbers", async t => {
  const page = await openPage(t, "index.html");
  await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({
    headers: { "Access-Control-Allow-Origin": "*" },
    json: { layers: [
      { type: "symbol", layout: { "text-field": ["get", "name"] } },
      { type: "symbol", layout: { "text-field": ["get", "ref"] } }
    ] }
  }));
  const fields = await page.evaluate(async () => {
    const style = await MapLabels.englishStyle();
    return style.layers.map(layer => layer.layout["text-field"]);
  });
  assert.deepEqual(fields[0], ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name:latin"], ["get", "name"]]);
  assert.deepEqual(fields[1], ["get", "ref"]);
});

test("Mae Kampong can be found across guides and in both languages, with nearby food and editable day", async t => {
  const page = await openPage(t, "index.html");
  await page.click(".nav-map");
  await page.fill("#place-search", "mae kampong");
  await page.waitForSelector(".other-guides");
  const first = page.locator("#place-results .place-row").first();
  assert.match(await first.textContent(), /Mae Kampong Village.*Chiang Mai/);
  await first.click();
  await page.waitForSelector("#place-info h3");
  assert.equal(await page.inputValue("#explore-destination"), "Chiang Mai");
  assert.match(await page.textContent("#place-facts"), /Huai Kaeo, Mae On/);
  const label = page.locator("#place-map .leaflet-tooltip");
  assert.equal(await label.textContent(), "Mae Kampong Village");
  assert.ok(await label.evaluate(el => el.clientWidth > el.clientHeight * 2));
  await page.click('[data-map-language="th"]');
  assert.equal(await page.textContent("#place-info h3"), "บ้านแม่กำปอง");
  assert.match(await page.textContent("#place-facts"), /แม่ออน เชียงใหม่/);
  assert.equal(await page.textContent("#explore-destination option:checked"), "เชียงใหม่");
  await page.waitForSelector('#place-map .leaflet-marker-icon[title="บ้านแม่กำปอง"]');
  await page.click("#back-to-results");
  for (const query of ["แม่กำปอง", "บ้านแม่กำปง", "Mae Kam Pong", "maekampong", "Mae Kampong Village"]) {
    await page.fill("#place-search", query);
    assert.equal(await first.locator("strong").textContent(), "บ้านแม่กำปอง", query);
  }
  await first.click();
  await page.click("#near-place");
  assert.match(await first.textContent(), /แม่กำปอง/);
  await page.click('[data-map-language="en"]');
  assert.match(await first.textContent(), /Mae Kampong/);
  await page.click("#nearby");
  await page.fill("#place-search", "Mae Kampong");
  assert.match(await page.textContent("#place-results"), /Kampong Coffee/);
  await page.click('[data-category-map="sights"]');
  await page.fill("#place-search", "Mae Kampong");
  assert.match(await page.textContent("#place-results"), /Mae Kampong Waterfall/);
  await first.click();
  await page.click("#plan-place");
  await page.selectOption("#stop-day", "2");
  await page.click('[data-map-language="th"]');
  assert.equal(await page.inputValue("#stop-day"), "2");
  await page.click("#add-stop");
  assert.equal(await page.inputValue('[data-itinerary-day="2"][data-itinerary-slot="morning"]'), "บ้านแม่กำปอง");
});

test("a late cross-guide lookup cannot replace newer search results or switch a planned trip", async t => {
  const page = await openPage(t, "index.html", { mobile: true });
  let resume;
  const pending = new Promise(resolve => { resume = resolve; });
  await page.route("**/places/search-index.json", async route => {
    await pending;
    return route.fallback();
  });
  await page.click(".finder-submit");
  await page.click('[data-step="itinerary"]');
  await page.locator('#planner-modal [data-explore="sights"]:visible').first().click();
  await page.fill("#place-search", "Mae Kampong");
  await page.fill("#place-search", "Grand Palace");
  resume();
  await page.waitForSelector(".place-row");
  assert.match(await page.textContent("#place-results"), /Grand Palace/);
  await page.fill("#place-search", "แม่กำปอง");
  await page.waitForSelector(".other-guides");
  assert.ok(await page.isDisabled("#explore-destination"));
  assert.equal(await page.locator("button.place-row").count(), 0);
  assert.match(await page.textContent("#place-results"), /Mae Kampong Village/);
  assert.ok(await page.locator("#explore").evaluate(el => el.scrollWidth <= el.clientWidth));
});

test("nearby restaurants use the attraction as origin, and location access is opt-in", async t => {
  const page = await openPage(t, "index.html");
  await page.evaluate(() => {
    window.positionRequests = 0;
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition(success) {
      window.positionRequests++;
      success({ coords: { latitude: 13.752534, longitude: 100.504737 } });
    } } });
  });
  await page.click(".nav-map");
  await page.locator("#place-map .map-group").first().click();
  await page.locator(".map-choices button").filter({ hasText: "Grand Palace" }).click();
  await page.click("#near-place");
  assert.equal(await page.getAttribute('[data-category-map="food"]', "aria-pressed"), "true");
  assert.match(await page.textContent("#browse-message"), /Grand Palace/);
  assert.match(await page.locator(".place-row").first().textContent(), /direct/);
  await page.locator(".place-row").first().click();
  await page.click("#get-route");
  assert.match(await page.textContent("#route-origin"), /Grand Palace/);
  assert.equal(await page.evaluate(() => window.positionRequests), 0);
  await page.click("#use-location");
  assert.equal(await page.evaluate(() => window.positionRequests), 1);
  assert.match(await page.textContent("#route-origin"), /My location/);
  await page.click("#explore-close");
  await page.click(".nav-map");
  assert.equal(await page.locator(".start-marker").count(), 0);
  assert.equal(await page.getAttribute("#navigate", "href"), null);
});

const mapsScript = "https://maps.googleapis.com/maps/api/js?*";
const mapsFixture = () => readFile(new URL("google-maps-fixture.js", import.meta.url), "utf8");

test("local Google setup, explicit searches, place details, nearby food, directions and planner", async t => {
  const page = await openPage(t, "index.html");
  const scripts = [], osrm = [];
  await page.route(mapsScript, async route => {
    scripts.push(new URL(route.request().url()).searchParams.get("key"));
    return route.fulfill({ contentType: "text/javascript", body: await mapsFixture() });
  });
  await page.route("https://routing.openstreetmap.de/**", route => { osrm.push(route.request().url()); return route.abort(); });
  await page.click(".nav-map");
  await page.waitForSelector("#place-map .map-number");
  await page.selectOption("#map-provider", "google");
  await page.waitForSelector("#map-setup");
  assert.equal(scripts.length, 0);
  await page.fill("#map-key", "local-demo-for-test");
  await page.click("#map-setup button[type=submit]");
  await page.frameLocator("#google-map iframe").locator(".map-number").first().waitFor();
  const frame = page.frame({ url: /google-map\.html$/ });
  assert.deepEqual(scripts, ["local-demo-for-test"]);
  assert.equal(await page.inputValue("#map-key"), "");
  assert.ok(await page.isHidden("#place-map"));
  assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes("local-demo-for-test")), false);
  await page.fill("#place-search", "art");
  assert.equal(await frame.evaluate(() => googleCalls.text.length), 1);
  await page.press("#place-search", "Enter");
  await frame.waitForFunction(() => googleCalls.text.length === 2);
  assert.match(await frame.evaluate(() => googleCalls.text[1].textQuery), /art in Bangkok, Thailand/);
  await page.frameLocator("#google-map iframe").locator(".map-number").click();
  await page.locator("#place-facts").filter({ hasText: "Monday" }).waitFor();
  assert.match(await page.textContent("#place-facts"), /Sample Street.*02 000/);
  assert.match(await page.textContent("#place-facts"), /Moderate.*Wheelchair entranceYes/);
  assert.match(await page.textContent("#place-info"), /Test provider/);
  assert.match(await page.textContent("#place-links"), /Website/);
  await page.click("#near-place");
  await page.locator(".place-row", { hasText: "Test café" }).click();
  await page.locator("#place-facts").filter({ hasText: "TakeawayNo" }).waitFor();
  assert.deepEqual(await frame.evaluate(() => googleCalls.nearby[0].locationRestriction.center), { lat: 13.72, lng: 100.51 });
  await page.click("#get-route");
  assert.ok(await page.isHidden("#osm-route-note"));
  assert.match(await page.getAttribute("#navigate", "href"), /destination_place_id=cafe-id/);
  await page.selectOption("#route-mode", "foot");
  await page.click("#draw-route");
  await page.waitForSelector("#route-summary");
  assert.match(await page.textContent("#route-summary"), /1.4 km.*16 min/);
  assert.match(await page.textContent("#route-message"), /Check footpath/);
  assert.equal(await frame.evaluate(() => polylineShown), true);
  assert.deepEqual(await frame.evaluate(() => googleCalls.routes[0]), {
    origin: "gallery-id", destination: "cafe-id", travelMode: "WALKING",
    fields: ["path", "distanceMeters", "durationMillis", "warnings"]
  });
  await page.click("#pick-start");
  assert.equal(await frame.evaluate(() => polylineShown), false);
  await frame.evaluate(() => testMap.events.click({ latLng: { lat: () => 13.8, lng: () => 100.5 } }));
  await page.selectOption("#route-mode", "car");
  await page.click("#draw-route");
  await page.waitForSelector("#route-summary");
  assert.equal(await frame.evaluate(() => googleCalls.routes[1].travelMode), "DRIVING");
  assert.deepEqual(await frame.evaluate(() => googleCalls.routes[1].origin), { lat: 13.8, lng: 100.5 });
  assert.equal(osrm.length, 0);
  await page.click("#plan-place");
  assert.ok(await page.isDisabled("#add-stop"));
  await page.fill("#stop-name", "Lunch by the river");
  await page.click("#add-stop");
  assert.match(await page.textContent("#meal-plan-list"), /Lunch by the river/);
  assert.doesNotMatch(await page.textContent("#meal-plan-list"), /Test café/);
});

test("configured Google map switches providers without leaking delayed searches, and recovers on quota failure", async t => {
  const page = await openPage(t, "index.html", { browserKey: "test-key", mobile: true });
  await page.route(mapsScript, async route => route.fulfill({ contentType: "text/javascript", body: await mapsFixture() }));
  await page.click('.explore-strip [data-explore="sights"]');
  await page.frameLocator("#google-map iframe").locator(".map-number").first().waitFor();
  const frame = page.frame({ url: /google-map\.html$/ });
  assert.ok(await page.locator("#explore").evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.equal(await page.locator("#place-map .leaflet-pane").count(), 0);
  await page.selectOption("#explore-destination", "Phuket");
  await frame.waitForFunction(() => googleCalls.text.at(-1).textQuery.includes("Phuket"));
  await frame.evaluate(() => testMap.events.dragend());
  await page.click("#search-area");
  await frame.waitForFunction(() => googleCalls.text.at(-1).locationRestriction?.north === 14);
  await page.fill("#place-search", "delay");
  await page.click("#submit-search");
  await frame.waitForFunction(() => !!window.resumeSearch);
  await page.selectOption("#map-provider", "osm");
  await page.waitForSelector("#place-map .map-number");
  await frame.evaluate(() => resumeSearch());
  assert.doesNotMatch(await page.textContent("#place-results"), /Test gallery/);
  assert.equal(await page.frameLocator("#google-map iframe").locator(".map-number").count(), 0);
  await page.selectOption("#map-provider", "google");
  await page.frameLocator("#google-map iframe").locator(".map-number").first().waitFor();
  await page.fill("#place-search", "fail");
  await page.click("#submit-search");
  await page.waitForSelector("#place-map");
  assert.equal(await page.inputValue("#map-provider"), "osm");
  assert.match(await page.textContent("#browse-message"), /OpenStreetMap/);
  assert.equal(await page.inputValue("#place-search"), "fail");
  await page.fill("#place-search", "");
  await page.waitForSelector("#place-map .map-number");
});

test("Google map language reloads only its map, accepts village queries and can search other local guides", async t => {
  const page = await openPage(t, "index.html", { browserKey: "sample" });
  const languages = [];
  await page.route(mapsScript, async route => {
    languages.push(new URL(route.request().url()).searchParams.get("language"));
    return route.fulfill({ contentType: "text/javascript", body: await mapsFixture() });
  });
  await page.click(".nav-map");
  await page.waitForSelector(".place-row");
  await page.fill("#place-search", "Mae Kampong");
  await page.click("#submit-search");
  await page.waitForSelector("#search-local");
  await page.click('[data-map-language="th"]');
  await page.locator("#search-local").filter({ hasText: "ค้นหา" }).waitFor();
  assert.deepEqual(languages, ["en", "th"]);
  const request = await page.frame({ url: /google-map\.html$/ }).evaluate(() => googleCalls.text.at(-1));
  assert.equal(request.language, "th");
  assert.equal(request.includedType, undefined);
  assert.match(request.textQuery, /Mae Kampong/);
  await page.click("#search-local");
  await page.waitForSelector(".other-guides");
  assert.match(await page.textContent("#place-results"), /บ้านแม่กำปอง/);
});

test("Google authorization failure automatically restores the local directory", async t => {
  const page = await openPage(t, "index.html", { browserKey: "rejected-demo" });
  await page.route(mapsScript, route => route.fulfill({ contentType: "text/javascript", body: "window.gm_authFailure();" }));
  await page.click(".nav-map");
  await page.waitForSelector("#place-map .map-number");
  assert.equal(await page.inputValue("#map-provider"), "osm");
  assert.match(await page.textContent("#browse-message"), /Check your key/);
  await page.fill("#place-search", "Grand Palace");
  await page.locator(".place-row", { hasText: "Grand Palace" }).first().click();
  assert.match(await page.textContent("#source-date"), /OpenStreetMap/);
});

test("trip steps update party, hotel, daily dates, estimate and print output", async t => {
  const page = await openPage(t, "index.html");
  await page.click(".finder-submit");
  assert.equal(await page.locator("[data-save-trip]").count(), 1);
  assert.equal(await page.locator("[data-panel]:visible").count(), 1);
  assert.ok(await page.isHidden("#traveler-count"));
  await page.getByRole("button", { name: "Add Children" }).click();
  assert.equal(await page.inputValue("#child-count"), "1");
  assert.equal(await page.inputValue("#room-count"), "2");
  assert.match(await page.textContent("#estimate-note"), /3 travelers/);
  assert.equal(await page.textContent("#estimate-total"), "฿13,700");
  await page.fill("#adult-count", "11");
  assert.ok(await page.getByRole("button", { name: "Add Children" }).isDisabled());
  await page.fill("#adult-count", "2");
  await page.getByRole("button", { name: "Remove Children" }).click();
  assert.equal(await page.inputValue("#room-count"), "1");
  await page.fill("#start-date", "2035-12-31");
  await page.click("#plan-next");
  assert.ok(await page.isVisible("#panel-budget"));
  await page.fill("#trip-budget-min", "1000");
  await page.fill("#trip-budget-max", "30000");
  assert.match(await page.textContent("#budget-balance"), /21,800/);
  await page.click("#plan-next");
  await page.selectOption("#hotel-choice", "own");
  assert.ok(await page.isHidden("#room-category"));
  assert.equal(await page.textContent("#cost-hotel"), "฿0");
  await page.click("#plan-next");
  await page.fill("#meal-budget-min", "1000");
  await page.fill("#meal-budget-max", "2000");
  await page.click("#plan-next");
  await page.click("#next-day");
  assert.match(await page.textContent('#trip-days [aria-pressed=true]'), /1 Jan/);
  const slot = page.locator('[data-itinerary-day="2"][data-itinerary-slot="morning"]');
  await slot.fill("Catch the ferry");
  page.once("dialog", dialog => dialog.dismiss());
  await page.click("#regenerate-itinerary");
  assert.equal(await slot.inputValue(), "Catch the ferry");
  await page.click("#review-trip-button");
  await page.waitForSelector("#print-trip");
  assert.equal(await page.textContent("#review-total"), "฿5,400");
  assert.match(await page.textContent(".review-day:nth-last-child(3)"), /Catch the ferry/);
  await page.evaluate(() => { window.print = () => { window.printed = true; }; });
  await page.click("#print-trip");
  assert.ok(await page.evaluate(() => window.printed));
  await page.emulateMedia({ media: "print" });
  assert.ok(await page.isHidden(".checkout-card"));
  assert.ok(await page.isHidden("main"));
  assert.ok(await page.isVisible(".review-card"));
  await page.emulateMedia({ media: "screen" });
  await page.click(".back-to-plan");
  assert.ok(await slot.isVisible());
});

test("mobile cost summary and validation bring travelers back to the right step", async t => {
  const page = await openPage(t, "index.html", { mobile: true });
  await page.click(".finder-submit");
  await page.selectOption("#planner-destination", "Phuket");
  await page.click("#show-estimate");
  assert.ok(await page.isVisible("#trip-preview"));
  assert.equal(await page.textContent("#preview-city"), "Phuket");
  assert.match(await page.getAttribute("#trip-artwork", "href"), /#coast$/);
  await page.keyboard.press("Escape");
  assert.ok(await page.isHidden("#trip-preview"));
  assert.ok(await page.isVisible("#panel-basics"));
  await page.fill("#adult-count", "12");
  await page.fill("#senior-count", "1");
  await page.click('[data-step="meals"]');
  await page.click("[data-save-trip]");
  assert.ok(await page.isVisible("#traveler-status"));
  assert.equal(await page.evaluate(() => document.activeElement.id), "adult-count");
  await page.fill("#adult-count", "1");
  await page.click('[data-step="itinerary"]');
  await page.click("#plan-fix");
  assert.ok(await page.isVisible("#panel-budget"));
  await page.fill("#trip-budget-min", "1000");
  await page.fill("#trip-budget-max", "50000");
  await page.click("#review-trip-button");
  assert.ok(await page.isVisible("#review-title"));
  await page.click(".back-to-plan");
  await page.click('[data-step="meals"]');
  await page.fill("#meal-budget-min", "1000");
  await page.click('[data-step="itinerary"]');
  await page.click("#plan-fix");
  assert.equal(await page.evaluate(() => document.activeElement.id), "meal-budget-max");
  await page.fill("#meal-budget-max", "2000");
  await page.click("#review-trip-button");
  assert.ok(await page.isVisible("#review-title"));
});

test("a traveler can cancel discarding edited days and changing destination", async t => {
  const page = await openPage(t, "index.html");
  await page.click(".finder-submit");
  await page.click('[data-step="itinerary"]');
  await page.locator("#trip-days button").last().click();
  const stop = page.locator('[data-itinerary-day="3"][data-itinerary-slot="afternoon"]');
  await stop.fill("Temple tour");
  await page.click('[data-step="basics"]');
  const warnings = [];
  page.on("dialog", async dialog => { warnings.push(dialog.message()); await dialog.dismiss(); });
  await page.selectOption("#planner-duration", "1");
  assert.equal(await page.inputValue("#planner-duration"), "3");
  await page.selectOption("#planner-destination", "Krabi");
  assert.equal(await page.inputValue("#planner-destination"), "Bangkok");
  assert.equal(warnings.length, 2);
  await page.selectOption("#planner-duration", "custom");
  await page.fill("#custom-days", "");
  await page.locator("#custom-days").pressSequentially("12");
  await page.press("#custom-days", "Enter");
  assert.equal(warnings.length, 2);
  assert.equal(await page.locator("#trip-days button").count(), 12);
  await page.click('[data-step="itinerary"]');
  assert.equal(await stop.inputValue(), "Temple tour");
});
