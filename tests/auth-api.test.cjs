const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { startTestApi } = require("./test-api.cjs");
const { resolveDatabaseName, userCollectionName } = require("../backend/server.js");
let api;
let baseUrl;

before(async () => {
  api = await startTestApi();
  baseUrl = api.origin;
});
after(async () => api?.close());

test("health endpoint reports readiness without exposing configuration", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("native MongoDB driver targets the existing users collection", () => {
  assert.equal(userCollectionName, "users");
});

test("database name comes from explicit config or the URI database path", () => {
  assert.equal(resolveDatabaseName("mongodb+srv://cluster.example/atlas-db", ""), "atlas-db");
  assert.equal(resolveDatabaseName("mongodb+srv://cluster.example/", "atlas-db"), "atlas-db");
  assert.throws(
    () => resolveDatabaseName("mongodb+srv://cluster.example/", ""),
    /MONGODB_DB/
  );
});

test("signup validates fields before accessing the database", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({ name: "A", email: "traveler@example.test", password: "short" })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /name between 2 and 80/i);
});

test("login rejects malformed credentials with a generic error", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({ email: "not-an-email", password: "secret" })
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Email or password is incorrect." });
});

test("account mutations reject origins outside the configured allowlist", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://untrusted.example"
    },
    body: JSON.stringify({ name: "Traveler", email: "traveler@example.test", password: "password123" })
  });
  assert.equal(response.status, 403);
});

test("signup, login, current-user lookup, and logout complete a secure session flow", async () => {
  const signupResponse = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({
      name: "Test Traveler",
      email: "  TRAVELER@example.test ",
      password: "a-unique-test-password"
    })
  });
  assert.equal(signupResponse.status, 201);
  const signupBody = await signupResponse.json();
  assert.equal(signupBody.user.name, "Test Traveler");
  assert.equal(signupBody.user.email, "traveler@example.test");
  assert.match(signupBody.user.id, /^[a-f\d]{24}$/i);
  const signupCookie = signupResponse.headers.get("set-cookie");
  assert.match(signupCookie, /HttpOnly/i);
  assert.match(signupCookie, /SameSite=Lax/i);
  assert.doesNotMatch(JSON.stringify(signupBody), /password/i);

  const duplicateResponse = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({
      name: "Another Traveler",
      email: "traveler@example.test",
      password: "another-test-password"
    })
  });
  assert.equal(duplicateResponse.status, 409);

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://example.test"
    },
    body: JSON.stringify({ email: "traveler@example.test", password: "a-unique-test-password" })
  });
  assert.equal(loginResponse.status, 200);
  const loginCookie = loginResponse.headers.get("set-cookie").split(";")[0];

  const currentUserResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: loginCookie }
  });
  assert.equal(currentUserResponse.status, 200);
  assert.equal((await currentUserResponse.json()).user.email, "traveler@example.test");

  const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: loginCookie,
      Origin: "http://example.test"
    },
    body: "{}"
  });
  assert.equal(logoutResponse.status, 200);
  assert.match(logoutResponse.headers.get("set-cookie"), /twarMalSession=;.*Expires=Thu, 01 Jan 1970/i);

  const expiredSessionResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: loginCookie }
  });
  assert.equal(expiredSessionResponse.status, 401);
});

function send(path, { cookie, method = "GET", body, origin = "http://example.test" } = {}) {
  return fetch(baseUrl + "/api" + path, {
    method, headers: { "Content-Type": "application/json", Origin: origin, ...(cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body)
  });
}

async function signup(email) {
  const response = await send("/auth/signup", { method: "POST", body: { name: "Sample traveler", email, password: "sample-password" } });
  assert.equal(response.status, 201);
  return response.headers.get("set-cookie").split(";")[0];
}

const plan = {
  destination: "Bangkok", startDate: "2098-05-30", days: 1, customDuration: false,
  adults: 2, children: 0, seniors: 1, style: "Slow & serene", pickup: "Hotel",
  arrivalDetails: "Meet at reception", mustSee: "", accessibility: "none", accessibilityNotes: "", specialRequest: "",
  budgetMin: 1000, budgetMax: 50000, tier: "budget", hotel: "budget-1", roomCategory: "normal", roomView: "standard",
  bedType: "twin", rooms: 2, roomCountAutomatic: true, transport: "none", vehicleType: "", vehicleModel: "",
  vehicles: 1, vehicleCountAutomatic: true, mealMin: null, mealMax: null, fineDining: false, appliedMealAllowance: null,
  appliedBestFitOverage: false, meals: [], itineraryCustomized: true,
  itinerary: [{ day: 1, morning: "Meet friends", afternoon: "Temple", evening: "Market" }], estimate: 5500
};

test("saved trips are private, editable by owner only and cannot include checkout data", async () => {
  const owner = await signup("owner@example.test");
  const other = await signup("other@example.test");
  const save = body => send("/trips", { cookie: owner, method: "POST", body });
  assert.equal((await send("/trips")).status, 401);
  assert.equal((await send("/trips", { cookie: owner, method: "POST", body: plan, origin: "https://example.invalid" })).status, 403);
  for (const bad of [{ cardNumber: "test" }, { ownerId: "someone" }, { status: "confirmed" }, { days: 31 },
    { adults: 12 }, { destination: "Unknown" }, { startDate: "2098-02-30" }, { itinerary: [{ ...plan.itinerary[0], cvc: "test" }] }]) {
    assert.equal((await save({ ...plan, ...bad })).status, 400);
  }
  const response = await save(plan);
  assert.equal(response.status, 201);
  const { trip } = await response.json();
  assert.equal(trip.status, "draft");
  const path = "/trips/" + trip.id;
  const list = await send("/trips", { cookie: owner });
  assert.equal(list.headers.get("cache-control"), "no-store");
  assert.deepEqual((await list.json()).trips, [trip]);
  assert.equal(trip.travelers, 3);
  assert.equal(trip.plan, undefined);
  assert.deepEqual((await (await send("/trips", { cookie: other })).json()).trips, []);
  for (const method of ["GET", "PUT", "DELETE"]) {
    assert.equal((await send(path, { cookie: other, method, body: method === "PUT" ? plan : null })).status, 404);
  }
  const updated = { ...plan, specialRequest: "Updated sample" };
  assert.equal((await send(path, { cookie: owner, method: "PUT", body: updated })).status, 200);
  assert.deepEqual((await (await send(path, { cookie: owner })).json()).trip.plan, updated);
  assert.equal((await send(path, { cookie: owner, method: "DELETE" })).status, 200);
  assert.equal((await send(path, { cookie: owner })).status, 404);
});

test("test requests preserve their original itinerary and only their owner can cancel", async () => {
  const cookie = await signup("booking@example.test");
  const other = await signup("outsider@example.test");
  const response = await send("/trips/requests", { cookie, method: "POST", body: plan });
  assert.equal(response.status, 201);
  const { trip } = await response.json();
  assert.equal(trip.status, "pending");
  const path = "/trips/" + trip.id;
  assert.equal((await send(path + "/cancel", { cookie: other, method: "POST" })).status, 404);
  assert.equal((await send(path, { cookie, method: "PUT", body: plan })).status, 404);
  assert.equal((await send(path, { cookie, method: "DELETE" })).status, 404);
  assert.equal((await send(path + "/cancel", { cookie, method: "POST" })).status, 200);
  assert.equal((await (await send(path, { cookie })).json()).trip.status, "cancelled");
});

test("profile updates are limited to name and password changes replace the session", async () => {
  const email = "profile@example.test";
  const cookie = await signup(email);
  const profile = await send("/auth/profile", { cookie, method: "PUT", body: { name: "  New name ", email: "fake@example.test" } });
  const { user } = await profile.json();
  assert.equal(user.name, "New name");
  assert.equal(user.email, email);
  const change = currentPassword => send("/auth/password", { cookie, method: "PUT", body: { currentPassword, newPassword: "new-sample-password" } });
  assert.equal((await change("incorrect")).status, 400);
  const response = await change("sample-password");
  assert.equal(response.status, 200);
  const fresh = response.headers.get("set-cookie").split(";")[0];
  assert.equal((await send("/auth/me", { cookie })).status, 401);
  assert.equal((await send("/auth/me", { cookie: fresh })).status, 200);
  const login = password => send("/auth/login", { method: "POST", body: { email, password } });
  assert.equal((await login("sample-password")).status, 401);
  assert.equal((await login("new-sample-password")).status, 200);
});
