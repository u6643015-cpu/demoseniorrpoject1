"""Optional refresh of the ODbL place guide from a Geofabrik Thailand extract.
Usage: python3 scripts/extract-places.py /path/to/thailand.osm.pbf (requires osmium)
"""

from pathlib import Path
import collections
import json
import math
import re
import sys
import osmium as osm

src = sys.argv[1]
groups = {
    "amenity": [
        "restaurant",
        "cafe",
        "food_court",
        "fast_food",
        "ice_cream",
        "marketplace",
        "place_of_worship",
        "arts_centre",
        "theatre",
    ],
    "tourism": [
        "attraction",
        "artwork",
        "museum",
        "gallery",
        "viewpoint",
        "zoo",
        "theme_park",
        "aquarium",
    ],
    "historic": [
        "castle",
        "monument",
        "temple",
        "ruins",
        "archaeological_site",
        "memorial",
        "fort",
        "palace",
    ],
    "natural": ["beach", "cave_entrance", "hot_spring"],
    "waterway": ["waterfall"],
    "leisure": ["park", "garden", "water_park", "nature_reserve"],
    "place": ["town", "village", "hamlet", "island"],
}
tags = [(k, v) for k, values in groups.items() for v in values]

# Read multipolygons as well as standalone points and ways. Keep only the
# node references we need, so importing the country does not require a GIS DB.
records, needed, members = [], set(), {}
for item in osm.FileProcessor(src, osm.osm.RELATION).with_filter(osm.filter.TagFilter(*tags)):
    t = dict(item.tags)
    if t.get("type") != "multipolygon" or t.get("access") in ("no", "private"):
        continue
    if not any(t.get(k) for k in ("name", "name:en", "name:th")):
        continue
    record = {"osm": "r" + str(item.id), "t": t, "nodes": []}
    for part in item.members:
        if part.type == "w" and part.role != "inner":
            members.setdefault(part.ref, []).append(record)
    records.append(record)
for way in osm.FileProcessor(src, osm.osm.WAY).with_filter(osm.filter.IdFilter(set(members))):
    nodes = [node.ref for node in way.nodes]
    needed.update(nodes)
    for record in members[way.id]:
        record["nodes"].extend(nodes)
for item in osm.FileProcessor(src, osm.osm.NODE | osm.osm.WAY).with_filter(osm.filter.TagFilter(*tags)):
    t = dict(item.tags)
    if not any(t.get(k) for k in ("name", "name:en", "name:th")):
        continue
    if t.get("access") in ("private", "no"):
        continue
    record = {"osm": item.type_str() + str(item.id), "t": t}
    if item.is_node():
        record["pos"] = [item.location.lat, item.location.lon]
    else:
        record["nodes"] = [node.ref for node in item.nodes]
        needed.update(record["nodes"])
    records.append(record)
print(len(records), len(needed), flush=True)
locations = {
    n.id: (n.location.lat, n.location.lon)
    for n in osm.FileProcessor(src, osm.osm.NODE).with_filter(osm.filter.IdFilter(needed))
}
for item in records:
    if "nodes" in item:
        pts = [locations[n] for n in item.pop("nodes") if n in locations]
        if pts:
            item["pos"] = [round((min(coords) + max(coords)) / 2, 6) for coords in zip(*pts)]

# Put a few familiar landmarks first, then sort by completeness and proximity.
featured = """
w23482754 w23481741 w48966995 w230010054 n4438022589
w114651040 w93414647 w243018795 w537040355 w204897611 w458258686 w393447653
w223698118 w1297672173 n4395955589 w242673271 r4235947 w1020885012 n5334944621
r18543708 r19738774 w500680454 n3800777800 w168899785 w1073664297
w208503425 w451486555 w981475836 n369735869 n4572311991 w242566465
w246391044 w361509815 w242668515 n1978947684 w446506030 n6115150685
n1195421011 w575026504 n2077185464 n5314772921 w242648106 n1700557610
w170860502 n3266347661 w244555510 w91228600 w91115478 r5661081
n7121055787 w96477683 w211483783 w197512482 w40152529 w79265224
w396662120 w242171820 w106843845 w106843853
""".split()
aliases = {
    "r18543708": "Railay Beach",
    "r18543716": "Railay East Beach",
    "w458258686": "Blue Temple",
    "w197512482": "Wat Mahathat",
    "w242171820": "Wat Mahathat",
    "w40152529": "Wat Chaiwatthanaram",
    "w242648106": "Sairee Beach",
    "n4395955589": "Old Phuket Town",
    "w23481741": "Temple of the Dawn",
    "w246391044": "Chaweng Beach",
    "n4572311991": "Bridge over the River Kwai",
}
# Focus and approximate search area in km. Assign border results to the nearest destination.
areas = {
    "Bangkok": (13.752, 100.501, 16),
    "Chiang Mai": (18.788, 98.985, 46),
    "Chiang Rai": (19.907, 99.832, 16),
    "Pattaya": (12.93, 100.886, 12),
    "Phuket": (7.884, 98.362, 21),
    "Krabi": (8.044, 98.841, 17),
    "Rayong": (12.682, 101.303, 23),
    "Hua Hin": (12.565, 99.958, 14),
    "Cha-am": (12.795, 99.98, 13),
    "Kanchanaburi": (14.034, 99.52, 16),
    "Koh Samui": (9.528, 100.016, 13.5),
    "Nakhon Nayok": (14.25, 101.248, 19),
    "Khao Kho": (16.707, 100.997, 17),
    "Khao Yai": (14.504, 101.404, 20),
    "Koh Phi Phi": (7.741, 98.775, 7.8),
    "Koh Tao": (10.096, 99.837, 5),
    "Koh Phangan": (9.731, 100.019, 11),
    "Koh Lipe": (6.489, 99.305, 1.9),
    "Koh Chang": (12.05, 102.314, 14),
    "Koh Samet": (12.563, 101.455, 4.5),
    "Ayutthaya": (14.353, 100.567, 9),
    "Sukhothai": (17.02, 99.747, 13),
    "Koh Larn": (12.923, 100.777, 3.4),
}
fields = {
    "hours": "opening_hours",
    "phone": "phone contact:phone",
    "website": "website contact:website",
    "menu": "website:menu menu:url",
    "cuisine": "cuisine",
    "fee": "fee",
    "access": "wheelchair",
    "veg": "diet:vegetarian",
    "vegan": "diet:vegan",
    "halal": "diet:halal",
    "outdoor": "outdoor_seating",
    "takeaway": "takeaway",
    "wifi": "internet_access",
    "booking": "reservation",
    "wiki": "wikipedia",
    "alt": "alt_name:en alt_name",
    "localAlt": "alt_name:th",
}


def distance(pos, area):
    lat, lon = pos
    a, b, r = area
    return math.hypot(lat - a, (lon - b) * math.cos(math.radians(a))) * 111.2


def guide(records):
    results = {name: [] for name in areas}
    # The village node and the residential area use different Thai spellings.
    # Keep both searchable. Nearby listings often only say "Mae On".
    kampong = next((r["pos"] for r in records if r["osm"] == "n2488959421"), None)
    for row in records:
        if "pos" not in row:
            continue
        pos, t = row["pos"], row["t"]
        dest = min(areas, key=lambda key: distance(pos, areas[key]))
        km = distance(pos, areas[dest])
        if km > areas[dest][2]:
            continue
        name = t.get("name:en") or t.get("name:th-Latn") or t.get("name") or t.get("name:th")
        local = t.get("name:th") or t.get("name")
        if (
            not name
            or len(name) > 200
            or re.search(
                "(^[?0-9 ]+$|^(restaurant|cafe|coffee|coffee shop|food|thai food|ร้านอาหาร|ร้านกาแฟ|no name|unknown|viewpoint|temple|[Cc]losed)$|permanently closed|^ᐅ)",
                name,
                re.I,
            )
        ):
            continue
        kind = next((t[k] for k, values in groups.items() if t.get(k) in values), None)
        if kind == "place_of_worship" and (t.get("religion") == "buddhist" or name.startswith("Wat ")):
            kind = "temple"
        if t.get("castle_type") == "palace":
            kind = "palace"
        if t.get("waterway") == "waterfall":
            kind = "waterfall"
        entry = dict(id=row["osm"], name=name, kind=kind, pos=[round(x, 6) for x in pos])
        if local and name != local:
            entry["local"] = local
        for label, keys in fields.items():
            value = next((t[key] for key in keys.split() if t.get(key)), None)
            if value and len(value) < 300 and value not in (name, local):
                if label in ("menu", "website") and not re.match("^https?://[^ /]+", value):
                    continue
                if label == "phone" and not re.fullmatch("[+0-9().; /-]{6,50}", value):
                    continue
                entry[label] = value
        address, address_th = [], []
        for part in (
            "housenumber",
            "street",
            "place",
            "subdistrict",
            "district",
            "city",
            "province",
            "postcode",
        ):
            key = "addr:" + part
            value = t.get(key + ":en") or t.get(key)
            if value and value not in address:
                address.append(value)
            thai = t.get(key + ":th") or t.get(key) or value
            if thai and thai not in address_th:
                address_th.append(thai)
        if address and not (len(address) == 1 and address[0].isdigit()):
            entry["address"] = ", ".join(address)
        if address_th and address_th != address:
            entry["addressTh"] = ", ".join(address_th)
        if entry["id"] in aliases:
            entry["alt"] = aliases[entry["id"]]
        if entry["id"] == "n2488959421":
            entry.update(
                name="Mae Kampong Village", local="บ้านแม่กำปอง", kind="village",
                alt="Ban Mae Kampong", localAlt="บ้านแม่กำปง",
                aliases="Mae Kam Pong Mae Kham Pong Baan Mae Kampong หมู่บ้านแม่กำปอง แม่คำปอง",
                address="Huai Kaeo, Mae On, Chiang Mai 50130",
                addressTh="ห้วยแก้ว แม่ออน เชียงใหม่ 50130",
                website="https://www.tourismthailand.org/attraction/mae-kampong-village",
            )
        elif kampong and dest == "Chiang Mai" and distance(pos, (*kampong, 0)) < 1.2:
            entry.update(area="Mae Kampong", areaTh="แม่กำปอง")
            if entry["id"] == "n261548236":
                entry.update(local="น้ำตกแม่กำปอง", localAlt="น้ำตกแม่คำปอง")
            if entry["id"] == "n8230327829":
                entry.update(name="Khao Soi Kloy Jai", local=local)
            if entry["id"] == "n8230327831":
                entry.update(name="Lung Pud Pa Peng", local=local)
        score = sum(
            v
            for k, v in {
                "local": 3,
                "website": 4,
                "address": 3,
                "phone": 3,
                "hours": 5,
                "cuisine": 3,
                "access": 1,
                "fee": 2,
                "wiki": 8,
                "menu": 3,
            }.items()
            if k in entry
        )
        score += 3 * ("wikidata" in t) + 3 * ("tourism" in t) + 2 * ("historic" in t)
        score += 3 * (kind == "restaurant") + 4 * (kind in ("beach", "waterfall", "viewpoint", "museum"))
        score -= 6 * ("brand" in t) + 3 * (kind in ("artwork", "memorial", "fast_food"))
        score -= 6 * km / areas[dest][2]
        if entry["id"] in featured:
            score = 200 - featured.index(entry["id"])
        results[dest].append((score, entry))
    for dest, entries in results.items():
        entries.sort(key=lambda item: -item[0])
        unique = collections.defaultdict(list)
        clean = []
        for _, p in entries:
            key = p["name"].lower()
            if any(distance(p["pos"], q + [0]) < 0.08 for q in unique[key]):
                continue
            unique[key].append(p["pos"])
            clean.append(p)
        results[dest] = clean
    return results


def add_streets(data):
    """Nearby road labels are orientation hints, never inferred postal addresses."""
    # Grid cells are at least 260 m across in Thailand. Find a named road
    # vertex within 200 m of each pin without comparing all pairs.
    cells = collections.defaultdict(list)
    for places in data.values():
        for place in places:
            lat, lon = place["pos"]
            cells[(int(lat * 400), int(lon * 400))].append(place)

    roads = {}
    for way in (
        osm.FileProcessor(src, osm.osm.WAY)
        .with_filter(osm.filter.KeyFilter("highway"))
        .with_filter(osm.filter.KeyFilter("name", "name:en", "name:th"))
    ):
        label = way.tags.get("name:en") or way.tags.get("name") or way.tags.get("name:th")
        if not label or way.tags.get("access") == "private":
            continue
        labels = (label, way.tags.get("name:th") or way.tags.get("name"))
        for ref in way.nodes:
            roads.setdefault(ref.ref, labels)

    nearest = {}
    for point in osm.FileProcessor(src, osm.osm.NODE).with_filter(osm.filter.IdFilter(set(roads))):
        lat, lon = point.location.lat, point.location.lon
        x, y = int(lat * 400), int(lon * 400)
        for a in range(x - 1, x + 2):
            for b in range(y - 1, y + 2):
                for place in cells.get((a, b), ()):
                    km = distance(place["pos"], (lat, lon, 0))
                    if km >= nearest.get(place["id"], 0.2):
                        continue
                    nearest[place["id"]] = km
                    street, street_th = roads[point.id]
                    place.pop("nearTh", None)
                    if street not in place.get("address", ""):
                        place["near"] = street
                        if street_th and street_th != street:
                            place["nearTh"] = street_th
                    else:
                        place.pop("near", None)


data = guide(records)
add_streets(data)

out = Path(__file__).resolve().parents[1] / "front-end/web/places"
out.mkdir(exist_ok=True)
date = osm.io.Reader(src).header().get("osmosis_replication_timestamp")[:10]
for name, places in data.items():
    filename = name.lower().replace(" ", "-") + ".json"
    # Each place has a stable OSM feature ID. Keep one per line for diffs.
    with open(out / filename, "w", encoding="utf8") as f:
        f.write('{"date":' + json.dumps(date) + ',"places":[\n')
        f.write(
            ",\n".join(json.dumps(place, ensure_ascii=False, separators=(",", ":")) for place in places)
        )
        f.write("\n]}\n")
    print(name, len(places))
