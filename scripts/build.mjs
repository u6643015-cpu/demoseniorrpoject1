import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ["front-end/web/index.html", "dist/index.html"],
  ["front-end/web/styles.css", "dist/styles.css"],
  ["front-end/web/app.js", "dist/app.js"],
  ["front-end/web/assets/twar-mal-logo.jpeg", "dist/assets/twar-mal-logo.jpeg"],
  ["front-end/admin/admin.html", "dist/admin.html"],
  ["front-end/admin/admin.css", "dist/admin.css"],
  ["front-end/admin/admin.js", "dist/admin.js"]
];

for (const [source, destination] of files) {
  const destinationPath = path.join(root, destination);
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  fs.copyFileSync(path.join(root, source), destinationPath);
}

console.log(`Built ${files.length} files into dist/.`);
