import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

for (const page of ["login.html", "signup.html"]) {
  const html = fs.readFileSync(path.join(dist, page), "utf8");
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  check(new Set(ids).size === ids.length, `${page} contains duplicate IDs.`);
  check(/<form\b[^>]*data-auth-form=/.test(html), `${page} is missing its authentication form.`);
  check(!html.includes("__AUTH_API_ORIGIN__"), `${page} contains an unprocessed API origin placeholder.`);
  check(/name="email"[^>]*type="email"|type="email"[^>]*name="email"/.test(html), `${page} is missing a typed email field.`);
  check(/src="auth\.js"/.test(html) && /href="auth\.css"/.test(html), `${page} is missing shared authentication assets.`);
  check(/href="index\.html"/.test(html), `${page} is missing its return-to-site link.`);
  for (const button of html.matchAll(/<button\b[^>]*>/g)) {
    check(/\btype="(?:button|submit)"/.test(button[0]), `${page} has a button without an explicit type.`);
  }
  for (const reference of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(?:https?:|#|mailto:|tel:)/.test(reference[1])) continue;
    check(fs.existsSync(path.join(dist, reference[1])), `${page} references a missing local file: ${reference[1]}.`);
  }
}

const login = fs.readFileSync(path.join(dist, "login.html"), "utf8");
const signup = fs.readFileSync(path.join(dist, "signup.html"), "utf8");
const authScript = fs.readFileSync(path.join(dist, "auth.js"), "utf8");
const server = fs.readFileSync(path.join(root, "backend/server.js"), "utf8");
check(/href="signup\.html"/.test(login), "Login page must link to signup.");
check(/href="login\.html"/.test(signup), "Signup page must link to login.");
check(/name="confirmPassword"/.test(signup), "Signup must ask for password confirmation.");
check(/confirmPassword[\s\S]*passwords do not match/i.test(authScript), "Signup must reject mismatched passwords.");
check(/credentials:\s*"include"/.test(authScript), "Browser requests must send the HttpOnly session cookie.");
check(/\/api\/auth\/signup/.test(server) && /\/api\/auth\/login/.test(server), "Backend is missing signup or login routes.");
check(/bcrypt\.hash/.test(server) && /bcrypt\.compare/.test(server), "Backend must hash and verify passwords with bcrypt.");
check(/httpOnly:\s*true/.test(server), "Session cookie must be HttpOnly.");

if (failures.length) {
  console.error(`Authentication UI audit failed: ${failures.length} problem(s).`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log("Authentication UI audit passed: login/signup pages and API wiring are present.");
}
