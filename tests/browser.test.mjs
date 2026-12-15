import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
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
async function openPage(t, file, { mobile = false, account } = {}) {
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
    if (url.pathname.startsWith("/api/auth/")) {
      if (account) return account(route, url);
      return route.fulfill({ status: 401, json: { error: "Signed out" } });
    }
    if (!url.href.startsWith(site)) return route.abort();
    const path = new URL("../dist/" + url.pathname.slice("/travel/".length), import.meta.url);
    if (path.pathname.endsWith(".html")) {
      const html = await readFile(path, "utf8");
      return route.fulfill({ contentType: "text/html", body: html.replace(/name="auth-api-origin" content="[^"]*"/, 'name="auth-api-origin" content=""') });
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
  await morning.fill("Meet friends");
  await page.selectOption("#hotel-choice", "own");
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
  await page.selectOption("#transport-choice", "car");
  await page.fill("#vehicle-count", "13");
  await page.selectOption("#transport-choice", "none");
  await page.fill("#trip-budget-min", "1000");
  await page.fill("#trip-budget-max", "80000");
  await page.fill("#meal-budget-min", "500");
  assert.equal(await page.isDisabled("#review-trip-button"), true);
  await page.fill("#meal-budget-min", "");
  await page.fill("#room-count", "3");
  await page.click("#apply-budget");
  assert.equal(await page.inputValue("#room-count"), "3");
  assert.ok((await page.textContent("#budget-spend")).includes(await page.textContent("#estimate-total")));
  assert.deepEqual(await page.locator("#planner-form :invalid").evaluateAll(fields => fields.map(el => el.id)), []);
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
    if (url.pathname.endsWith("/me")) return route.fulfill({ status: 401, json: { error: "Signed out" } });
    return route.fulfill({ json: { user: { name: "Example", email: "demo@example.test" } } });
  }});
  const button = page.locator('header .account-trigger:visible').first();
  await button.click();
  await page.fill('#signin-form [name="email"]', "demo@example.test");
  await page.fill('#signin-form [name="password"]', "demo-password");
  await page.click('#signin-form [type="submit"]');
  await page.waitForSelector("#account-modal.open", { state: "detached" });
  assert.equal(requests.at(-1).origin, "http://127.0.0.1:5001");
  assert.equal(await button.textContent(), "Account");
  await page.locator(".lang-toggle:visible").first().click();
  assert.equal(await button.textContent(), "บัญชี");
  await button.click();
  await page.click("[data-auth-logout]");
  await page.waitForSelector("#signin-form");
  assert.equal(await button.textContent(), "เข้าสู่ระบบ");
  assert.equal(await page.isVisible("#signup-form"), false);
});
