import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const built = file => readFileSync(new URL("../dist/" + file, import.meta.url), "utf8");
const app = built("app.js");
const destinations = vm.runInNewContext(app.slice(0, app.indexOf("const translations")) + "destinations");
const ids = new Set();
const food = new Set(["restaurant", "cafe", "ice_cream", "fast_food", "food_court"]);
const index = JSON.parse(built("places/search-index.json"));
let dining = 0;
for (const city of destinations) {
  const slug = city.toLowerCase().replaceAll(" ", "-");
  const { date, places } = JSON.parse(built("places/" + slug + ".json"));
  assert.deepEqual(index[slug].map(([id]) => id), places.map(p => p.id), city + " search index is stale");
  if (city === "Chiang Mai") {
    const village = places.find(p => p.name === "Mae Kampong Village");
    assert.equal(village?.local, "บ้านแม่กำปอง");
    assert.equal(village.kind, "village");
    assert.ok(Math.abs(village.pos[0] - 18.8654) < 0.01 && Math.abs(village.pos[1] - 99.3501) < 0.01);
    for (const kind of ["waterfall", "cafe", "restaurant"]) {
      assert.ok(places.some(p => p.kind === kind && p.area === "Mae Kampong"), "Missing Mae Kampong " + kind);
    }
  }
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(places.some(p => p.kind === "restaurant"), city + " needs restaurants");
  assert.ok(places.some(p => !food.has(p.kind)), city + " needs sights");
  for (const p of places) {
    assert.match(p.id, /^[nwr]\d+$/);
    assert.ok(!ids.has(p.id), "Duplicate feature " + p.id);
    ids.add(p.id);
    assert.ok(p.name && p.kind && p.name.length <= 250);
    assert.ok(p.pos[0] >= 5 && p.pos[0] <= 21 && p.pos[1] >= 97 && p.pos[1] <= 106, "Invalid pin " + p.id);
    for (const link of [p.menu, p.website]) if (link) assert.match(link, /^https?:\/\//);
    if (food.has(p.kind)) dining++;
  }
}
console.log("Guide checked across " + destinations.length + " destinations with " + dining + " food listings and " + (ids.size - dining) + " sights.");
