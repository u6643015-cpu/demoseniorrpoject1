import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ["front-end/web/index.html", "dist/index.html"],
  ["front-end/web/styles.css", "dist/styles.css"],
  ["front-end/web/app.js", "dist/app.js"],
  ["front-end/web/auth.css", "dist/auth.css"],
  ["front-end/web/auth.js", "dist/auth.js"],
  ["front-end/web/login.html", "dist/login.html"],
  ["front-end/web/signup.html", "dist/signup.html"],
  ["front-end/web/assets/twar-mal-logo.jpeg", "dist/assets/twar-mal-logo.jpeg"],
  ["front-end/admin/admin.html", "dist/admin.html"],
  ["front-end/admin/admin.css", "dist/admin.css"],
  ["front-end/admin/admin.js", "dist/admin.js"]
];

const authApiOrigin = process.env.AUTH_API_ORIGIN || "";
if (authApiOrigin) {
  const parsedOrigin = new URL(authApiOrigin);
  if (!["http:", "https:"].includes(parsedOrigin.protocol)
    || parsedOrigin.pathname !== "/"
    || parsedOrigin.search
    || parsedOrigin.hash
    || parsedOrigin.username
    || parsedOrigin.password) {
    throw new Error("AUTH_API_ORIGIN must be an HTTP(S) origin without a path, query, or fragment.");
  }
  if (process.env.GITHUB_ACTIONS === "true" && parsedOrigin.protocol !== "https:") {
    throw new Error("AUTH_API_ORIGIN must use HTTPS when building for GitHub Actions.");
  }
}

for (const [source, destination] of files) {
  const destinationPath = path.join(root, destination);
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  let contents = fs.readFileSync(path.join(root, source));
  if (destination.endsWith(".html")) {
    contents = Buffer.from(contents.toString("utf8").replaceAll("__AUTH_API_ORIGIN__", authApiOrigin));
  }
  fs.writeFileSync(destinationPath, contents);
}

console.log(`Built ${files.length} files into dist/.`);
