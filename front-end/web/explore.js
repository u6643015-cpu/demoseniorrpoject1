// Leaflet uses [latitude, longitude]. OSRM's request and GeoJSON use the reverse.
(() => {
  const dialog = qs("#explore");
  // Keep the map language independent of any unsaved trip form.
  let mapLanguage = currentLanguage;
  const l = (english, thai) => mapLanguage === "th" ? thai : english;
  const destination = qs("#explore-destination");
  const provider = qs("#map-provider");
  const setup = qs("#map-setup");
  const localPreview = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  const googleGuide = new GoogleGuide(() => {
    googleRejected = true;
    if (usingGoogle && dialog.open) useFallback();
  }, pos => {
    if (usingGoogle && picking) setStart(pos, { name: "Map pin", local: "หมุดบนแผนที่" });
  }, () => {
    if (usingGoogle && !selected && matching.length) qs("#search-area").hidden = false;
  });
  const panel = qs(".place-panel");
  const browser = qs("#place-browser");
  const details = qs("#place-details");
  const results = qs("#place-results");
  const search = qs("#place-search");
  const routePanel = qs("#route-panel");
  const addPanel = qs("#add-place-panel");
  const mode = qs("#route-mode");
  const day = qs("#stop-day");
  const slot = qs("#stop-time");
  const pageSize = 16;
  const dining = new Set(["restaurant", "cafe", "food_court", "fast_food", "ice_cream"]);
  const destinationThai = {
    "Chiang Mai": "เชียงใหม่", "Chiang Rai": "เชียงราย", Pattaya: "พัทยา", Phuket: "ภูเก็ต", Bangkok: "กรุงเทพฯ",
    Krabi: "กระบี่", Rayong: "ระยอง", "Hua Hin": "หัวหิน", "Cha-am": "ชะอำ", Kanchanaburi: "กาญจนบุรี",
    "Koh Samui": "เกาะสมุย", "Nakhon Nayok": "นครนายก", "Khao Kho": "เขาค้อ", "Khao Yai": "เขาใหญ่",
    "Koh Phi Phi": "เกาะพีพี", "Koh Tao": "เกาะเต่า", "Koh Phangan": "เกาะพะงัน", "Koh Lipe": "เกาะหลีเป๊ะ",
    "Koh Chang": "เกาะช้าง", "Koh Samet": "เกาะเสม็ด", Ayutthaya: "อยุธยา", Sukhothai: "สุโขทัย", "Koh Larn": "เกาะล้าน"
  };
  const cityLabel = city => l(city, destinationThai[city] || city);
  const slug = city => city.toLowerCase().replaceAll(" ", "-");
  const types = {
    village: ["Village", "หมู่บ้าน"], town: ["Town", "เมือง"], hamlet: ["Hamlet", "หมู่บ้านเล็ก"],
    island: ["Island", "เกาะ"],
    restaurant: ["Restaurant", "ร้านอาหาร"], cafe: ["Café", "คาเฟ่"], food_court: ["Food court", "ศูนย์อาหาร"],
    fast_food: ["Fast food", "อาหารจานด่วน"], ice_cream: ["Ice cream", "ไอศกรีม"],
    temple: ["Temple", "วัด"], beach: ["Beach", "ชายหาด"], place_of_worship: ["Place of worship", "ศาสนสถาน"],
    marketplace: ["Market", "ตลาด"], gallery: ["Gallery", "แกลเลอรี"], artwork: ["Art", "งานศิลปะ"],
    museum: ["Museum", "พิพิธภัณฑ์"], arts_centre: ["Arts centre", "ศูนย์ศิลปะ"], theatre: ["Theatre", "โรงละคร"],
    park: ["Park", "สวนสาธารณะ"], garden: ["Garden", "สวน"], viewpoint: ["Viewpoint", "จุดชมวิว"],
    memorial: ["Memorial", "อนุสรณ์สถาน"], waterfall: ["Waterfall", "น้ำตก"], monument: ["Monument", "อนุสาวรีย์"],
    palace: ["Palace", "พระราชวัง"], ruins: ["Ruins", "โบราณสถาน"], theme_park: ["Theme park", "สวนสนุก"],
    attraction: ["Attraction", "สถานที่เที่ยว"], zoo: ["Zoo", "สวนสัตว์"], water_park: ["Water park", "สวนน้ำ"],
    cave_entrance: ["Cave entrance", "ปากถ้ำ"], hot_spring: ["Hot spring", "น้ำพุร้อน"],
    archaeological_site: ["Archaeological site", "แหล่งโบราณคดี"], nature_reserve: ["Nature reserve", "เขตอนุรักษ์"],
    fort: ["Fort", "ป้อมปราการ"], castle: ["Castle", "ปราสาท"], aquarium: ["Aquarium", "พิพิธภัณฑ์สัตว์น้ำ"]
  };
  const displayName = place => mapLanguage === "th" && place.local ? place.local : place.name;
  const typeName = place => place.google
    ? place.google.primaryTypeDisplayName || (place.food ? l("Dining", "ร้านอาหาร") : l("Attraction", "สถานที่เที่ยว"))
    : l(...types[place.kind]);
  const clean = text => text.replaceAll("_", " ").replaceAll(";", ", ");
  const normalized = text => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const formatDistance = metres => metres < 1000
    ? Math.round(metres) + l(" m", " ม.") : (metres / 1000).toFixed(1) + l(" km", " กม.");
  const number = value => value.toLocaleString(mapLanguage === "th" ? "th-TH" : "en-GB");
  const coordinates = pos => pos.map(value => value.toFixed(5)).join(", ");
  let map, markers, activeRoute, startMarker, observer, labels;
  let guideIndex, searchVersion = 0;
  let places = [], matching = [], category, page, sourceDate, area, selected, selectedOrder, fromPlanner;
  let start, picking, loadController, routeController, lastRoute = 0;
  let locationVersion = 0;
  let resultsScroll = 0;
  let usingGoogle = false, googleRejected = false, browserKey = "";
  const configuration = fetch("map-config.json", { cache: "no-store", signal: AbortSignal.timeout(3000) })
    .then(response => response.ok ? response.json() : {})
    .then(config => {
      if (config.browserKey) {
        browserKey = config.browserKey;
        provider.value = "google";
      }
    })
    .catch(() => {}) // An unconfigured static preview still has the local guide.
    .finally(() => { provider.hidden = !localPreview && !browserKey; });

  function node(tag, text, className = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    return el;
  }

  function external(label, url) {
    const link = node("a", label + " ↗", "guide-link");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function mapsSearch(query) {
    return "https://www.google.com/maps/search/?" + new URLSearchParams({
      api: "1", query: [query, destination.value, "Thailand"].join(", ")
    });
  }

  function initMap() {
    if (map) return;
    map = L.map("place-map", { zoomControl: false, minZoom: 3, maxZoom: 19, worldCopyJump: true });
    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: "topright" }).addTo(map);
    labels = new MapLabels(map);
    markers = L.layerGroup().addTo(map);
    map.on("click", event => {
      if (usingGoogle || !picking) return;
      const { lat, lng } = event.latlng.wrap();
      setStart([lat, lng], { name: "Map pin", local: "หมุดบนแผนที่" });
    });
    map.on("zoomend", drawPins);
    map.on("dragend zoomend", () => {
      if (!usingGoogle && !selected && places.length) qs("#search-area").hidden = false;
    });
    observer = new ResizeObserver(() => { if (!usingGoogle && dialog.open) map.invalidateSize({ animate: false }); });
    observer.observe(qs("#place-map"));
  }

  function pin(pos, label, text, className) {
    const icon = L.divIcon({ html: text, className: "map-number " + className, iconSize: [30, 30] });
    // Use a text node for community-provided names. Leaflet parses string tooltips as HTML.
    return L.marker(pos, { icon, title: label, riseOnHover: true })
      .bindTooltip(node("span", label), { direction: "top", offset: [0, -16], permanent: className.startsWith("active") });
  }

  function fit(points, maxZoom = 16) {
    if (!points.length) return;
    if (usingGoogle) googleGuide.fit(points, maxZoom);
    else map.fitBounds(points, { animate: false, padding: [36, 45], maxZoom });
    qs("#search-area").hidden = true;
  }

  // Cluster pins that would overlap at the current zoom. List and map
  // numbers stay in sync even when several venues share a building.
  function drawPins() {
    if (usingGoogle || selected || !places.length || !dialog.open) return;
    markers.clearLayers();
    const groups = [];
    matching.slice(page * pageSize, (page + 1) * pageSize).forEach((place, i) => {
      const point = map.latLngToLayerPoint(place.pos);
      let group = groups.find(item => point.distanceTo(item.point) < 35);
      if (!group) {
        group = { point, pos: place.pos, items: [] };
        groups.push(group);
      }
      group.items.push({ place, order: String(i + 1) });
    });
    for (const { pos, items } of groups) {
      const style = category === "food" ? "food-marker" : "";
      if (items.length === 1) {
        const { place, order } = items[0];
        pin(pos, displayName(place), order, style).on("click", () => selectPlace(place, order)).addTo(markers);
        continue;
      }
      const choices = node("div", "", "map-choices");
      for (const { place, order } of items) {
        const button = node("button", order + ". " + displayName(place));
        button.type = "button";
        button.onclick = () => { map.closePopup(); selectPlace(place, order); };
        choices.append(button);
      }
      const label = items.length + l(" places here", " สถานที่บริเวณนี้");
      pin(pos, label, "×" + items.length, style + " map-group").bindPopup(choices, {
        minWidth: 175, maxHeight: Math.max(80, map.getSize().y - 100)
      }).addTo(markers);
    }
  }

  function showPage(refit = true) {
    const version = ++searchVersion;
    const slice = matching.slice(page * pageSize, (page + 1) * pageSize);
    results.replaceChildren();
    if (usingGoogle) googleGuide.clearPins();
    else markers.clearLayers();
    const count = matching.length;
    qs("#place-total").textContent = number(count) + l(count === 1 ? " place" : " places", " สถานที่");
    qs("#clear-area").hidden = !area;
    qs(".place-pages").hidden = count <= pageSize;
    qs("#place-prev").disabled = page === 0;
    qs("#place-next").disabled = (page + 1) * pageSize >= count;
    qs("#page-count").textContent = (page + 1) + " / " + Math.ceil(count / pageSize);
    panel.scrollTop = 0;
    if (!count) {
      if (!usingGoogle && !area && !start && normalized(search.value).length >= 3) suggestGuides(version);
      if (usingGoogle && search.value.trim()) {
        const local = node("button", l("Search local guides", "ค้นหาในคู่มือท้องถิ่น"), "map-link");
        local.id = "search-local";
        local.type = "button";
        local.onclick = () => {
          provider.value = "osm";
          loadGuide({ query: search.value });
        };
        results.append(local);
      }
      results.append(node("p", l("No matches. Try another keyword, category or area.", "ไม่พบสถานที่ ลองเปลี่ยนคำค้น หมวดหมู่ หรือพื้นที่")),
        external(l("Search Google Maps", "ค้นหาใน Google Maps"), mapsSearch(search.value.trim() || (category === "food" ? "restaurants" : "attractions"))));
      return;
    }
    slice.forEach((place, index) => {
      const label = displayName(place);
      const order = String(index + 1);
      const style = category === "food" ? "food-marker" : "";
      const item = node("button", "", "place-row");
      item.type = "button";
      const copy = node("span", "");
      const subtitle = [typeName(place)];
      if (place.area) subtitle.push(l(place.area, place.areaTh));
      if (place.cuisine) subtitle.push(clean(place.cuisine));
      else if (place.near && !start && !place.area) {
        const street = l(place.near, place.nearTh || place.near);
        if (mapLanguage === "th" || !/[ก-๙]/.test(street)) subtitle.push(street);
      }
      if (place.google && place.address) subtitle.push(place.address);
      if (start && !usingGoogle) subtitle.push(formatDistance(map.distance(start.pos, place.pos)) + l(" direct", " ทางตรง"));
      copy.append(node("strong", label), node("small", subtitle.join(" · ")));
      item.append(node("span", order, "map-number " + style), copy);
      item.addEventListener("click", () => selectPlace(place, order));
      results.append(item);
      if (usingGoogle) {
        googleGuide.pin(place.pos, label, order, style, () => selectPlace(place, order));
        appendCredits(results, place);
      }
    });
    if (refit) fit(slice.map(place => place.pos));
    if (!usingGoogle) drawPins();
  }

  function searchKeys(names, other) {
    const titles = names.filter(Boolean).map(normalized);
    return {
      key: titles.join(" ") + " " + normalized(other.join(" ")),
      joined: titles.map(title => title.replaceAll(" ", "")).join("|"),
      primary: titles[0].replaceAll(" ", "")
    };
  }

  function queryMatcher() {
    const query = normalized(search.value);
    const words = query.split(" ");
    const joined = words.join("");
    return {
      matches: p => p.joined.includes(joined) || words.every(word => p.key.includes(word)),
      rank: p => {
        // A village should precede a museum, café or waterfall named after it.
        if (p.kind === "village" && p.joined.includes(joined)) return 0;
        if (p.primary === joined) return 1;
        return p.primary.includes(joined) ? 2 : p.joined.includes(joined) ? 3 : 4;
      }
    };
  }

  async function loadIndex() {
    const response = await fetch("places/search-index.json");
    if (!response.ok) throw new Error("No guide index");
    const index = await response.json();
    return destinations.flatMap(city => (index[slug(city)] || []).map(([id, kind, name, local, aliases]) => ({
      city, id, kind, name, local, ...searchKeys([name, local, aliases], [])
    })));
  }

  async function suggestGuides(version) {
    // Only search local, bundled names. Never send keystrokes to an external service.
    let index;
    try {
      guideIndex ??= loadIndex();
      index = await guideIndex;
    } catch {
      guideIndex = null;
      return;
    }
    if (version !== searchVersion || !dialog.open || usingGoogle) return;
    const { matches, rank } = queryMatcher();
    const suggestions = index.filter(p => p.city !== destination.value && dining.has(p.kind) === (category === "food") && matches(p))
      .sort((a, b) => rank(a) - rank(b)).slice(0, 8);
    if (!suggestions.length) return;
    qs("#place-total").textContent = l("Other destinations", "จุดหมายอื่น");
    const heading = node("div", "", "other-guides");
    heading.append(node("p", fromPlanner
      ? l("Found in another guide. Change the destination in your trip to add it.", "พบในจุดหมายอื่น เปลี่ยนจุดหมายในแผนเที่ยวเพื่อเพิ่มสถานที่")
      : l("Choose a place to open its map.", "เลือกสถานที่เพื่อเปิดแผนที่")));
    results.replaceChildren(heading);
    for (const place of suggestions) {
      const item = node(fromPlanner ? "div" : "button", "", "place-row");
      const copy = node("span", "");
      copy.append(node("strong", displayName(place)), node("small", typeName(place) + " · " + cityLabel(place.city)));
      item.append(copy);
      if (!fromPlanner) {
        item.type = "button";
        item.onclick = () => {
          destination.value = place.city;
          loadGuide({ query: search.value, openId: place.id });
        };
      }
      results.append(item);
    }
  }

  function filterPlaces(refit = true) {
    if (usingGoogle) return searchGoogle(refit);
    const { matches, rank } = queryMatcher();
    matching = places.filter(place => place.food === (category === "food")
      && (!area || area.contains(place.pos)) && matches(place));
    if (start) {
      const distances = new Map(matching.map(place => [place, map.distance(start.pos, place.pos)]));
      matching.sort((a, b) => distances.get(a) - distances.get(b));
    } else if (search.value.trim()) {
      matching.sort((a, b) => rank(a) - rank(b));
    }
    page = 0;
    showPage(refit);
  }

  function setCategory(value, refresh = true) {
    category = value;
    qsa("[data-category-map]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.categoryMap === value)));
    search.value = "";
    searchHint();
    if (refresh && !search.disabled) filterPlaces(!area);
  }

  function searchHint() {
    search.placeholder = category === "food" ? l("Search by restaurant or cuisine…", "ค้นหาร้านหรือประเภทอาหาร…")
      : l("Search places, beaches, temples…", "ค้นหาสถานที่ ชายหาด วัด…");
  }

  function setLoading(loading) {
    search.disabled = qs("#nearby").disabled = qs("#submit-search").disabled = loading;
    qsa("[data-category-map]").forEach(button => { button.disabled = loading; });
    if (loading) qs("#place-total").textContent = l("Loading places…", "กำลังโหลดสถานที่…");
  }

  function resetGuide() {
    searchVersion++;
    loadController?.abort();
    clearStart();
    area = selected = null;
    places = matching = [];
    details.hidden = routePanel.hidden = addPanel.hidden = true;
    browser.hidden = false;
    for (const selector of ["#place-results", "#place-facts", "#place-info", "#place-links", "#source-date", "#route-summary"]) {
      qs(selector).replaceChildren();
    }
    qs("#stop-name").value = qs("#map-key").value = "";
    qs("#browse-message").textContent = "";
    qs("#map-notice").hidden = qs("#clear-area").hidden = qs("#search-area").hidden = qs(".place-pages").hidden = true;
    markers?.clearLayers();
    map?.closePopup();
    googleGuide.clearPins();
    search.value = "";
    panel.scrollTop = 0;
  }

  function useFallback() {
    provider.value = "osm";
    loadGuide({ query: search.value });
    qs("#browse-message").textContent = l(
      "Google Maps is unavailable. Showing OpenStreetMap. Check your key and quota, then reload to retry.",
      "Google Maps ไม่พร้อมใช้งาน กำลังแสดง OpenStreetMap โปรดตรวจสอบคีย์และโควตาแล้วโหลดหน้าใหม่"
    );
  }

  async function searchGoogle(refit = true) {
    loadController?.abort();
    const controller = new AbortController();
    loadController = controller;
    setLoading(true);
    matching = [];
    results.replaceChildren();
    googleGuide.clearPins();
    qs("#search-area").hidden = true;
    qs("#browse-message").textContent = start
      ? l("Starting from ", "เริ่มจาก ") + displayName(start) : "";
    try {
      if (googleRejected) return useFallback();
      await googleGuide.connect(browserKey, mapLanguage);
      if (controller.signal.aborted) return;
      const found = await googleGuide.search({
        city: destination.value, food: category === "food", query: search.value.trim(), area, start, limit: pageSize
      });
      if (controller.signal.aborted) return;
      matching = found;
      page = 0;
      setLoading(false);
      showPage(refit);
    } catch {
      if (!controller.signal.aborted) useFallback();
    }
  }

  async function loadGuide({ query = "", openId } = {}) {
    resetGuide();
    usingGoogle = provider.value === "google";
    search.value = query;
    qs(".map-language").hidden = false;
    setup.hidden = !usingGoogle || !!browserKey;
    qs(".explore-body").hidden = !setup.hidden;
    destination.disabled = fromPlanner || !setup.hidden;
    qs("#place-map").hidden = qs("#osm-route-note").hidden = usingGoogle;
    qs("#google-map").hidden = qs("#google-privacy").hidden = qs("#google-route-note").hidden =
      qs("#submit-search").hidden = qs("#stop-label").hidden = !usingGoogle;
    if (!setup.hidden) {
      qs("#map-key").focus();
      return;
    }
    if (usingGoogle) return searchGoogle();
    initMap();
    map.invalidateSize({ animate: false });
    const controller = new AbortController();
    loadController = controller;
    setLoading(true);
    try {
      const response = await fetch("places/" + slug(destination.value) + ".json", { signal: controller.signal });
      if (!response.ok) throw new Error("Guide unavailable");
      const data = await response.json();
      if (controller.signal.aborted) return;
      sourceDate = data.date;
      places = data.places.map(p => {
        const diet = [["veg", "vegetarian มังสวิรัติ"], ["vegan", "vegan วีแกน"], ["halal", "halal ฮาลาล"]]
          .filter(([key]) => ["yes", "only"].includes(p[key])).map(([, text]) => text);
        const keys = searchKeys([p.name, p.local, p.alt, p.localAlt, p.aliases, p.area, p.areaTh],
          [...types[p.kind], p.cuisine, p.address, p.addressTh, p.near, p.nearTh, ...diet]);
        return { ...p, food: dining.has(p.kind), ...keys };
      });
      setLoading(false);
      filterPlaces();
      if (!matching.length && places.length) fit(places.slice(0, pageSize).map(place => place.pos));
      if (openId) {
        const place = places.find(p => p.id === openId);
        if (place) {
          matching = [place, ...matching.filter(p => p.id !== openId)];
          selectPlace(place, "1");
        }
      }
      labels.set(mapLanguage);
    } catch {
      if (controller.signal.aborted) return;
      qs("#place-total").textContent = l("Could not load places.", "โหลดสถานที่ไม่สำเร็จ");
      const retry = node("button", l("Try again", "ลองอีกครั้ง"), "guide-link");
      retry.type = "button";
      retry.onclick = loadGuide;
      results.append(retry, external(l("Open Google Maps", "เปิด Google Maps"), mapsSearch(category === "food" ? "restaurants" : "attractions")));
    }
  }

  function fact(label, value) {
    if (!value) return;
    const row = node("div", "");
    const detail = node("dd", "");
    detail.append(value);
    row.append(node("dt", label), detail);
    qs("#place-facts").append(row);
  }

  function hoursLabel(value) {
    if (!value) return l("Hours not listed. Check with the venue.", "ไม่มีข้อมูลเวลาเปิด โปรดสอบถามสถานที่");
    const weekdays = {
      Mo: ["Mon", "จ."], Tu: ["Tue", "อ."], We: ["Wed", "พ."], Th: ["Thu", "พฤ."],
      Fr: ["Fri", "ศ."], Sa: ["Sat", "ส."], Su: ["Sun", "อา."]
    };
    return value.replaceAll("Mo-Su", l("Daily", "ทุกวัน"))
      .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, key => l(...weekdays[key]))
      .replace(/;\s*/g, " · ");
  }

  function appendCredits(container, place) {
    for (const credit of place.google.attributions || []) {
      const label = credit.provider || credit.providerURI || String(credit);
      const line = node("p", "", "guide-note");
      line.append(/^https?:\/\//i.test(credit.providerURI) ? external(label, credit.providerURI) : label);
      container.append(line);
    }
  }

  async function loadGoogleDetails(place) {
    let status = l("Check details with the venue.", "ตรวจสอบข้อมูลกับสถานที่ก่อนเดินทาง");
    try {
      await googleGuide.details(place);
    } catch {
      status = l("Extra details unavailable. Check Google Maps.", "ไม่สามารถโหลดข้อมูลเพิ่มเติมได้ โปรดตรวจสอบใน Google Maps");
    }
    if (selected === place) placeFacts(place, status);
  }

  function placeFacts(place, googleStatus) {
    const name = displayName(place);
    const info = qs("#place-info");
    const links = qs("#place-links");
    info.replaceChildren(node("h3", name), node("p", [typeName(place), place.google ? "Google Maps" : cityLabel(destination.value)].join(" · "), "place-type"));
    const secondName = name === place.name ? place.local : place.name;
    if (secondName) info.append(node("p", secondName));
    if (place.alt) info.append(node("p", clean(place.alt)));
    if (place.cuisine) info.append(node("p", clean(place.cuisine)));
    qs("#place-facts").replaceChildren();
    fact(l("Address", "ที่อยู่"), l(place.address, place.addressTh || place.address) ||
      (place.google ? "" : [l(place.area, place.areaTh), cityLabel(destination.value), l("Thailand", "ประเทศไทย")].filter(Boolean).join(", ")));
    fact(l("Nearby street", "ถนนใกล้เคียง"), l(place.near, place.nearTh || place.near));
    fact(l("Coordinates", "พิกัด"), coordinates(place.pos));
    if (!place.google || googleStatus) fact(l("Hours", "เวลาเปิด"), place.google && place.hours ? place.hours : hoursLabel(place.hours));
    if (place.phone) {
      const phone = node("a", place.phone, "guide-link");
      phone.href = "tel:" + place.phone.split(";")[0].replace(/[^+0-9]/g, "");
      fact(l("Phone", "โทรศัพท์"), phone);
    }
    if (place.google) {
      if (place.status === "CLOSED_TEMPORARILY") info.append(node("p", l("Temporarily closed", "ปิดชั่วคราว")));
      if (place.status === "CLOSED_PERMANENTLY") info.append(node("p", l("Permanently closed", "ปิดถาวร")));
      const prices = {
        FREE: l("Free", "ฟรี"), INEXPENSIVE: l("Inexpensive", "ราคาประหยัด"), MODERATE: l("Moderate", "ราคาปานกลาง"),
        EXPENSIVE: l("Expensive", "ราคาแพง"), VERY_EXPENSIVE: l("Very expensive", "ราคาแพงมาก")
      };
      fact(l("Price level", "ระดับราคา"), prices[place.google.priceLevel]);
      const features = [
        [l("Wheelchair entrance", "ทางเข้าสำหรับรถเข็น"), place.google.accessibilityOptions?.hasWheelchairAccessibleEntrance],
        [l("Outdoor seats", "ที่นั่งกลางแจ้ง"), place.google.hasOutdoorSeating],
        [l("Takeaway", "ซื้อกลับ"), place.google.hasTakeout],
        [l("Vegetarian", "มังสวิรัติ"), place.google.servesVegetarianFood],
        [l("Reservations", "จองล่วงหน้า"), place.google.isReservable]
      ];
      for (const [label, value] of features) {
        if (typeof value === "boolean") fact(label, value ? l("Yes", "มี") : l("No", "ไม่มี"));
      }
      const url = "https://www.google.com/maps/search/?" + new URLSearchParams({
        api: "1", query: name, query_place_id: place.google.id
      });
      links.replaceChildren(external(l("Photos & reviews on Google Maps", "รูปและรีวิวใน Google Maps"),
        /^https:\/\//i.test(place.mapsURL) ? place.mapsURL : url));
      if (/^https?:\/\//i.test(place.website)) links.append(external(l("Website", "เว็บไซต์"), place.website));
      appendCredits(info, place);
      qs("#source-date").textContent = googleStatus || l("Loading details…", "กำลังโหลดข้อมูล…");
      return;
    }
    const attributes = {
      fee: ["Entry fee", "ค่าเข้า"], access: ["Wheelchair access", "รถเข็น"], veg: ["Vegetarian", "มังสวิรัติ"],
      vegan: ["Vegan", "วีแกน"], halal: ["Halal", "ฮาลาล"], outdoor: ["Outdoor seats", "ที่นั่งกลางแจ้ง"],
      takeaway: ["Takeaway", "ซื้อกลับ"], wifi: ["Internet", "อินเทอร์เน็ต"], booking: ["Reservations", "จองล่วงหน้า"]
    };
    const terms = { yes: l("Yes", "มี"), no: l("No", "ไม่มี"), limited: l("Limited", "มีข้อจำกัด"), only: l("Only", "เท่านั้น") };
    for (const [key, label] of Object.entries(attributes)) {
      if (place[key]) fact(l(...label), Object.hasOwn(terms, place[key]) ? terms[place[key]] : clean(place[key]));
    }
    links.replaceChildren(external(l("Photos & reviews on Google Maps", "รูปและรีวิวใน Google Maps"), mapsSearch(place.name)));
    for (const [url, label] of [[place.website, l("Website", "เว็บไซต์")], [place.menu, l("Menu", "เมนู")]]) {
      if (/^https?:\/\//i.test(url)) links.append(external(label, url));
    }
    const wiki = place.wiki?.match(/^([a-z-]+):(.+)/i);
    if (wiki) links.append(external("Wikipedia", "https://" + wiki[1] + ".wikipedia.org/wiki/" + encodeURIComponent(wiki[2])));
    const osmType = { n: "node", w: "way", r: "relation" }[place.id[0]];
    links.append(external("OpenStreetMap", "https://www.openstreetmap.org/" + osmType + "/" + place.id.slice(1)),
      external(l("Data license", "สัญญาอนุญาตข้อมูล"), "places/LICENSE.txt"));
    qs("#source-date").textContent = "© OpenStreetMap contributors · " + sourceDate
      + l(". Details may change. Check opening hours and the entrance before you go.", " ข้อมูลอาจเปลี่ยนแปลง โปรดตรวจสอบเวลาเปิดและทางเข้าก่อนเดินทาง");
  }

  function renderSelection() {
    const place = selected;
    qs("#near-place").textContent = place.food ? l("Nearby attractions", "ที่เที่ยวใกล้ ๆ") : l("Nearby restaurants", "ร้านอาหารใกล้ ๆ");
    placeFacts(place);
    const style = "active " + (place.food ? "food-marker" : "");
    if (place.google) {
      qs(".map-language").hidden = true;
      googleGuide.clearPins();
      googleGuide.pin(place.pos, displayName(place), selectedOrder, style);
      qs("#stop-name").value = "";
      loadGoogleDetails(place);
    } else {
      markers.clearLayers();
      pin(place.pos, displayName(place), selectedOrder, style).addTo(markers);
    }
  }

  function selectPlace(place, order) {
    locationVersion++;
    selected = place;
    selectedOrder = order;
    resultsScroll = panel.scrollTop;
    browser.hidden = routePanel.hidden = addPanel.hidden = true;
    details.hidden = false;
    renderSelection();
    fit([place.pos]);
    panel.scrollTop = 0;
    qs("#back-to-results").focus({ preventScroll: true });
  }

  function backToResults() {
    cancelRoute();
    selected = null;
    qs(".map-language").hidden = false;
    details.hidden = true;
    browser.hidden = false;
    showPage();
    panel.scrollTop = resultsScroll;
    qs(".place-row", results)?.focus({ preventScroll: true });
  }

  function cancelRoute() {
    locationVersion++;
    routeController?.abort();
    routeController = null;
    activeRoute?.layer.remove();
    activeRoute = null;
    picking = false;
    if (usingGoogle) googleGuide.pickStart(false);
    qs("#place-map").classList.remove("picking");
    qs("#route-summary").hidden = true;
    qs("#route-message").textContent = "";
    qs("#draw-route").disabled = !start;
  }

  function updateDirections(refit = true) {
    const query = new URLSearchParams({
      api: "1", travelmode: mode.value === "foot" ? "walking" : "driving", destination: selected.pos.join(",")
    });
    if (start) query.set("origin", start.pos.join(","));
    if (start?.place) query.set("origin_place_id", start.place.id);
    if (selected.google) query.set("destination_place_id", selected.google.id);
    qs("#navigate").href = "https://www.google.com/maps/dir/?" + query;
    qs("#route-origin").textContent = start ? displayName(start) + " · " + coordinates(start.pos)
      : l("Choose a start above, or use “Start a route here” at another place.", "เลือกจุดเริ่มต้นด้านบน หรือกดใช้ที่นี่เป็นจุดเริ่มต้นที่สถานที่อื่น");
    qs("#draw-route").disabled = !start || !!routeController;
    if (refit && start) fit([start.pos, selected.pos]);
  }

  function clearStart() {
    start = null;
    cancelRoute();
    startMarker?.remove();
    startMarker = null;
    qs("#nearby").textContent = l("Near me", "ใกล้ฉัน");
    qs("#route-origin").textContent = "";
    qs("#navigate").removeAttribute("href");
  }

  function startLabel() {
    startMarker?.remove();
    const name = displayName(start);
    startMarker = usingGoogle ? googleGuide.pin(start.pos, name, "A", "start-marker")
      : pin(start.pos, name, "A", "start-marker").addTo(map);
    qs("#nearby").textContent = l("Clear start", "ล้างจุดเริ่มต้น");
    qs("#browse-message").textContent = usingGoogle ? l("Starting from ", "เริ่มจาก ") + displayName(start)
      : l("Closest to ", "ใกล้ที่สุดจาก ") + displayName(start) + l(" · straight-line distance", " · ระยะทางตรง");
  }

  function setStart(pos, { name, local, google }) {
    clearStart();
    start = { pos, name, local, place: google };
    startLabel();
    if (selected && !routePanel.hidden) updateDirections();
    else if (!selected) {
      area = null;
      filterPlaces();
    }
  }

  function locate() {
    cancelRoute();
    const version = locationVersion;
    const message = qs(selected ? "#route-message" : "#browse-message");
    message.textContent = l("Finding your location…", "กำลังหาตำแหน่งของคุณ…");
    const failed = () => {
      if (version === locationVersion) message.textContent = l("Location unavailable. Choose a place or pick a starting point on the map.", "หาตำแหน่งไม่ได้ โปรดเลือกสถานที่หรือปักหมุดบนแผนที่");
    };
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (version !== locationVersion) return;
      setStart([coords.latitude, coords.longitude], { name: "My location", local: "ตำแหน่งของฉัน" });
    }, failed, { timeout: 10000, maximumAge: 60000 });
  }

  async function osmRoute(signal) {
    // The shared routing service allows one request per second.
    const wait = 1050 - (Date.now() - lastRoute);
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    if (signal.aborted) return;
    lastRoute = Date.now();
    const points = [start.pos, selected.pos].map(([lat, lon]) => lon.toFixed(6) + "," + lat.toFixed(6)).join(";");
    const url = "https://routing.openstreetmap.de/routed-" + mode.value + "/route/v1/driving/" + points
      + "?overview=full&geometries=geojson&radiuses=350;350&steps=false";
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
    if (!response.ok) throw new Error("Routing service unavailable");
    const result = await response.json();
    const route = result.routes?.[0];
    if (signal.aborted || result.code !== "Ok" || route?.geometry?.type !== "LineString" || route.geometry.coordinates.length < 2
      || !Number.isFinite(route.duration) || !(route.distance > 0)) return;
    const layer = L.geoJSON(route.geometry, { style: { color: "#244dbc", weight: 6, opacity: .9 } }).addTo(map);
    fit([layer.getBounds().getNorthEast(), layer.getBounds().getSouthWest(), start.pos, selected.pos]);
    return { layer, distance: route.distance, duration: route.duration };
  }

  function showRouteSummary(route) {
    const minutes = Math.max(1, Math.round(route.duration / 60));
    const duration = (minutes >= 60 ? Math.floor(minutes / 60) + l(" h ", " ชม. ") : "") + minutes % 60 + l(" min", " นาที");
    qs("#route-summary").textContent = mode.selectedOptions[0].text + " · " + formatDistance(route.distance) + " · ≈ " + duration;
    qs("#route-summary").hidden = false;
    qs("#route-message").textContent = route.warning || l("Estimate to the nearest mapped access point. Check the entrance before leaving.", "ประมาณการถึงจุดเข้าถึงใกล้เคียง ตรวจสอบทางเข้าก่อนเดินทาง");
  }

  async function drawRoute() {
    if (!start || !selected || routeController) return;
    cancelRoute();
    const message = qs("#route-message");
    if (usingGoogle ? coordinates(start.pos) === coordinates(selected.pos) : map.distance(start.pos, selected.pos) < 10) {
      message.textContent = l("Choose a different starting point.", "โปรดเลือกจุดเริ่มต้นอื่น");
      return;
    }
    const controller = new AbortController();
    routeController = controller;
    qs("#draw-route").disabled = true;
    message.textContent = l("Finding a route…", "กำลังค้นหาเส้นทาง…");
    try {
      const route = usingGoogle
        ? await googleGuide.route(start, selected, mode.value === "foot", controller.signal)
        : await osmRoute(controller.signal);
      if (controller.signal.aborted) return;
      if (!route) {
        message.textContent = l("No route found. Try a closer road or another mode. Islands may need a boat.", "ไม่พบเส้นทาง ลองถนนที่ใกล้ขึ้นหรือเปลี่ยนวิธีเดินทาง บางเกาะต้องใช้เรือ");
        return;
      }
      activeRoute = route;
      showRouteSummary(activeRoute);
    } catch {
      if (!controller.signal.aborted) message.textContent = l("Route preview unavailable. Try Google Maps below.", "ไม่สามารถแสดงเส้นทางได้ ลองเปิด Google Maps ด้านล่าง");
    } finally {
      if (routeController === controller) {
        routeController = null;
        qs("#draw-route").disabled = false;
      }
    }
  }

  function updateStopNote() {
    let previous = "";
    if (fromPlanner) {
      previous = selected.food
        ? mealPlans.find(meal => meal.day === Number(day.value) && meal.meal === slot.value)?.restaurant
        : itineraryPlans[Number(day.value) - 1]?.[slot.value];
    }
    qs("#replace-note").textContent = previous
      ? l("This will replace “" + previous + "”.", "แทนที่รายการ “" + previous + "”")
      : l("You can edit this stop in the planner.", "แก้ไขรายการนี้ในหน้าวางแผนได้");
  }

  function stopSlots() {
    return selected.food
      ? [["Breakfast", l("Breakfast", "อาหารเช้า")], ["Lunch", l("Lunch", "อาหารกลางวัน")], ["Dinner", l("Dinner", "อาหารเย็น")]]
      : [["morning", l("Morning", "ช่วงเช้า")], ["afternoon", l("Afternoon", "ช่วงบ่าย")], ["evening", l("Evening", "ช่วงเย็น")]];
  }

  function chooseStop() {
    cancelRoute();
    routePanel.hidden = true;
    addPanel.hidden = !addPanel.hidden;
    if (addPanel.hidden) return;
    const days = fromPlanner ? durationDays() : (Number(qs("#quick-duration").value) || Number(qs("#custom-days").defaultValue));
    day.replaceChildren(...Array.from({ length: days }, (_, index) =>
      new Option(l("Day ", "วันที่ ") + (index + 1), String(index + 1))));
    slot.replaceChildren(...stopSlots().map(([value, label]) => new Option(label, value)));
    if (fromPlanner) day.value = String(tripEditor.day);
    if (selected.food) {
      slot.value = fromPlanner ? qs("#meal-type").value : "Lunch";
      if (fromPlanner) day.value = qs("#meal-day").value;
    }
    updateStopNote();
    qs("#add-stop").disabled = usingGoogle && !qs("#stop-name").value.trim();
    addPanel.scrollIntoView({ block: "nearest" });
    if (usingGoogle) qs("#stop-name").focus();
  }

  function addStop() {
    // Keep Google place data out of persisted trip records.
    const name = usingGoogle ? qs("#stop-name").value.trim() : displayName(selected);
    if (!name) return;
    const food = selected.food;
    dialog.close();
    if (!fromPlanner) {
      openPlanner({ fresh: true, destination: destination.value, duration: qs("#quick-duration").value, style: qs("#quick-style").value });
    }
    tripEditor.selectDay(Number(day.value));
    tripEditor.show(food ? "meals" : "itinerary");
    if (food) {
      qs("#meal-day").value = day.value;
      qs("#meal-type").value = slot.value;
      if (qs("#meal-preference").value === "Breakfast at hotel") qs("#meal-preference").value = "Local favorites & hidden gems";
      qs("#restaurant-name").value = name;
      qs("#add-meal").click();
      qs("#meal-plan-list").scrollIntoView({ block: "center" });
    } else {
      const field = qs('[data-itinerary-day="' + day.value + '"][data-itinerary-slot="' + slot.value + '"]');
      field.value = name;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.scrollIntoView({ block: "center" });
      field.focus({ preventScroll: true });
    }
    showToast(name + " · " + day.selectedOptions[0].text + " · " + slot.selectedOptions[0].text);
  }

  function localize() {
    dialog.lang = mapLanguage;
    for (const option of destination.options) option.text = cityLabel(option.value);
    qsa("[data-map-language]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.mapLanguage === mapLanguage));
    });
    searchHint();
    qsa("[data-map-th]").forEach(item => {
      item.dataset.mapEn ??= item.textContent;
      const thai = (dialog.contains(item) ? mapLanguage : currentLanguage) === "th";
      item.textContent = thai ? item.dataset.mapTh : item.dataset.mapEn;
    });
    const labels = {
      "#explore-close": ["Close map", "ปิดแผนที่"], "#explore-destination": ["Destination", "จุดหมาย"],
      ".map-language": ["Map language", "ภาษาแผนที่"], ".explore-map": ["Interactive map", "แผนที่"],
      ".place-tabs": ["Place categories", "หมวดหมู่สถานที่"],
      "#map-provider": ["Map provider", "ผู้ให้บริการแผนที่"],
      "#place-search": ["Search places", "ค้นหาสถานที่"], "#route-mode": ["Travel mode", "วิธีเดินทาง"],
      "#stop-day": ["Trip day", "วันเดินทาง"], "#stop-time": ["Time of day", "ช่วงเวลา"]
    };
    for (const [selector, pair] of Object.entries(labels)) qs(selector).setAttribute("aria-label", l(...pair));
  }

  function changeLanguage(language) {
    if (mapLanguage === language) return localize();
    mapLanguage = language;
    localize();
    if (!dialog.open) return;
    if (usingGoogle) {
      if (setup.hidden) loadGuide({ query: search.value });
      return;
    }
    if (!map) return;
    labels.set(language);
    if (search.disabled) return;
    const scroll = panel.scrollTop;
    map.closePopup();
    if (selected) {
      renderSelection();
      if (!addPanel.hidden) {
        for (const option of day.options) option.text = l("Day ", "วันที่ ") + option.value;
        stopSlots().forEach(([, label], i) => { slot.options[i].text = label; });
        updateStopNote();
      }
      if (!routePanel.hidden) {
        if (picking) qs("#route-message").textContent = l("Click or tap the map to set the starting point.", "แตะแผนที่เพื่อกำหนดจุดเริ่มต้น");
        updateDirections(false);
        if (activeRoute) showRouteSummary(activeRoute);
      }
    } else {
      showPage(false);
    }
    if (start) startLabel();
    panel.scrollTop = scroll;
  }

  qsa("[data-map-language]").forEach(button => {
    button.onclick = () => changeLanguage(button.dataset.mapLanguage);
  });
  destinations.forEach(name => destination.add(new Option(cityLabel(name), name)));
  qsa("[data-explore]").forEach(button => button.addEventListener("click", async () => {
    await configuration;
    if (dialog.open) return;
    fromPlanner = plannerModal.classList.contains("open");
    destination.disabled = fromPlanner;
    destination.value = fromPlanner ? destinationSelect.value : quickDestinationSelect.value;
    dialog.showModal();
    setCategory(button.dataset.explore, false);
    loadGuide();
  }));
  qs("#explore-close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    resetGuide();
    if (!browserKey) provider.value = "osm";
  });
  provider.onchange = destination.onchange = loadGuide;
  qs("#keep-osm").onclick = () => { provider.value = "osm"; loadGuide(); };
  setup.onsubmit = event => {
    event.preventDefault();
    if (!localPreview || !qs("#map-key").value.trim()) return;
    browserKey = qs("#map-key").value.trim();
    loadGuide();
  };
  search.oninput = () => { if (!usingGoogle) filterPlaces(!area); };
  qs("#place-query").onsubmit = event => {
    event.preventDefault();
    if (usingGoogle && !search.disabled) filterPlaces(!area);
  };
  qsa("[data-category-map]").forEach(button => button.onclick = () => setCategory(button.dataset.categoryMap));
  qs("#place-prev").onclick = () => { page--; showPage(); };
  qs("#place-next").onclick = () => { page++; showPage(); };
  qs("#search-area").onclick = () => {
    area = usingGoogle ? googleGuide.map.getBounds() : map.getBounds();
    qs("#search-area").hidden = true;
    filterPlaces(false);
  };
  qs("#clear-area").onclick = () => { area = null; filterPlaces(); };
  qs("#nearby").onclick = () => {
    if (!start) return locate();
    clearStart();
    qs("#browse-message").textContent = "";
    filterPlaces(!area);
  };
  qs("#back-to-results").onclick = backToResults;
  function browseFromHere(nextCategory) {
    setStart(selected.pos, selected);
    cancelRoute();
    area = selected = null;
    qs(".map-language").hidden = false;
    details.hidden = true;
    browser.hidden = false;
    setCategory(nextCategory);
    qs(".place-row", results)?.focus({ preventScroll: true });
  }
  qs("#start-here").onclick = () => browseFromHere(category);
  qs("#near-place").onclick = () => browseFromHere(selected.food ? "sights" : "food");
  qs("#get-route").onclick = () => {
    cancelRoute();
    addPanel.hidden = true;
    routePanel.hidden = !routePanel.hidden;
    if (routePanel.hidden) return;
    updateDirections();
    routePanel.scrollIntoView({ block: "nearest" });
  };
  qs("#pick-start").onclick = () => {
    cancelRoute();
    picking = true;
    qs("#route-message").textContent = l("Click or tap the map to set the starting point.", "แตะแผนที่เพื่อกำหนดจุดเริ่มต้น");
    if (usingGoogle) return googleGuide.pickStart(true);
    qs("#place-map").classList.add("picking");
    if (map.getZoom() > 14) map.setZoom(14, { animate: false });
  };
  qs("#use-location").onclick = locate;
  qs("#draw-route").onclick = drawRoute;
  mode.onchange = () => { cancelRoute(); updateDirections(); };
  qs("#plan-place").onclick = chooseStop;
  qs("#stop-name").oninput = event => { qs("#add-stop").disabled = !event.target.value.trim(); };
  day.onchange = slot.onchange = updateStopNote;
  qs("#add-stop").onclick = addStop;
  document.addEventListener("languagechange", () => changeLanguage(currentLanguage));
  localize();
})();
