import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const leaflet = "node_modules/leaflet/dist";
const files = [
  ["front-end/web/map-labels.js", "dist/map-labels.js"],
  ["node_modules/maplibre-gl/LICENSE.txt", "dist/maplibre/LICENSE.txt"],
  ["node_modules/@maplibre/maplibre-gl-leaflet/LICENSE", "dist/maplibre/adapter-LICENSE"],
  ["node_modules/@maplibre/maplibre-gl-leaflet/leaflet-maplibre-gl.js", "dist/maplibre/leaflet-maplibre-gl.js"],
  ...["maplibre-gl.js", "maplibre-gl.css"].map(file => [`node_modules/maplibre-gl/dist/${file}`, `dist/maplibre/${file}`]),
  ["front-end/web/planner.css", "dist/planner.css"],
  ["front-end/web/planner.js", "dist/planner.js"],
  ["front-end/web/assets/thailand.svg", "dist/assets/thailand.svg"],
  ["front-end/web/explore.css", "dist/explore.css"],
  ["front-end/web/google-map.html", "dist/google-map.html"],
  ["front-end/web/google-map.js", "dist/google-map.js"],
  ["front-end/web/explore.js", "dist/explore.js"],
  ["node_modules/leaflet/LICENSE", "dist/leaflet/LICENSE"],
  ...["leaflet.js", "leaflet.css", "leaflet.js.map"].map(file => [`${leaflet}/${file}`, `dist/leaflet/${file}`]),
  ...fs.readdirSync(path.join(root, leaflet, "images")).map(file => [`${leaflet}/images/${file}`, `dist/leaflet/images/${file}`]),
  ...fs.readdirSync(path.join(root, "front-end/web/places")).map(file => [`front-end/web/places/${file}`, `dist/places/${file}`]),
  ["front-end/web/index.html", "dist/index.html"],
  ["front-end/web/styles.css", "dist/styles.css"],
  ["front-end/web/app.js", "dist/app.js"],
  ["front-end/web/dashboard.css", "dist/dashboard.css"],
  ["front-end/web/dashboard.js", "dist/dashboard.js"],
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

// Search across destinations without downloading every guide's coordinates,
// addresses and contact details. The browser requests this only on a miss.
const searchIndex = {};
for (const [source] of files) {
  if (!source.startsWith("front-end/web/places/") || !source.endsWith(".json")) continue;
  const { places } = JSON.parse(fs.readFileSync(path.join(root, source), "utf8"));
  searchIndex[path.basename(source, ".json")] = places.map(({ id, kind, name, local, alt, localAlt, aliases, area, areaTh }) =>
    [id, kind, name, local, [alt, localAlt, aliases, area, areaTh].filter(Boolean).join(" ")]);
}
fs.writeFileSync(path.join(root, "dist/places/search-index.json"), JSON.stringify(searchIndex));

// Browser keys are visible to visitors. Publish only this allow-listed client
// setting, in a Git-ignored file that is overwritten even when the key is removed.
const localEnv = path.join(root, ".env.local");
const browserKey = process.env.GOOGLE_MAPS_BROWSER_KEY
  ?? (fs.existsSync(localEnv) ? parseEnv(fs.readFileSync(localEnv, "utf8")).GOOGLE_MAPS_BROWSER_KEY : "");
fs.writeFileSync(path.join(root, "dist/map-config.json"), JSON.stringify({ browserKey: browserKey?.trim() || "" }));

console.log(`Built ${files.length + 2} files into dist/.`);
