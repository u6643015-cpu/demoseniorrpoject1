// All Google overlays and SDK objects stay on this map. The explorer uses
// [latitude, longitude] pairs for user-selected points in either provider.
class GoogleGuide {
  constructor(onAuthFailure, onPick, onMove) {
    this.onAuthFailure = onAuthFailure;
    this.onPick = onPick;
    this.onMove = onMove;
    this.pins = [];
  }

  static point([lat, lng]) {
    return { lat, lng };
  }

  // The Maps SDK sets its language at script load. Give it a dedicated
  // same-origin document so changing languages never reloads the planner.
  async connect(key, language) {
    if (this.language === language && this.loading) return this.loading;
    this.language = language;
    this.map = null;
    const frame = document.createElement("iframe");
    frame.title = language === "th" ? "แผนที่ Google" : "Google Maps";
    frame.src = "google-map.html";
    this.frame = frame;
    this.loading = this.init(frame, key, language);
    document.getElementById("google-map").replaceChildren(frame);
    return this.loading;
  }

  async init(frame, key, language) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Map timed out")), 15000);
      frame.onerror = () => reject(new Error("Map frame unavailable"));
      frame.onload = () => {
        if (this.frame !== frame) return;
        const scope = frame.contentWindow;
        const doc = scope.document;
        doc.documentElement.lang = language;
        const script = doc.createElement("script");
        scope.gm_authFailure = () => {
          clearTimeout(timeout);
          if (this.frame === frame) this.onAuthFailure();
          reject(new Error("Map authorization failed"));
        };
        scope.twarMapReady = () => {
          clearTimeout(timeout);
          resolve();
        };
        script.onerror = () => {
          clearTimeout(timeout);
          reject(new Error("Map unavailable"));
        };
        script.async = true;
        script.src = "https://maps.googleapis.com/maps/api/js?" + new URLSearchParams({
          key, v: "weekly", loading: "async", callback: "twarMapReady", language, region: "TH"
        });
        doc.head.append(script);
      };
    });
    if (this.frame !== frame) return;
    const sdk = frame.contentWindow.google.maps;
    const [maps, marker, places, core] = await Promise.all(
      ["maps", "marker", "places", "core"].map(name => sdk.importLibrary(name))
    );
    if (this.frame !== frame) return;
    this.sdk = sdk;
    this.maps = maps;
    this.Bounds = core.LatLngBounds;
    this.Marker = marker.AdvancedMarkerElement;
    this.Place = places.Place;
    this.map = new maps.Map(frame.contentDocument.getElementById("canvas"), {
      mapId: "DEMO_MAP_ID", center: { lat: 13.75, lng: 100.5 }, zoom: 6,
      clickableIcons: false, mapTypeControl: false, fullscreenControl: false,
      streetViewControl: false, gestureHandling: "greedy"
    });
    this.map.addListener("click", ({ latLng }) => {
      if (latLng) this.onPick([latLng.lat(), latLng.lng()]);
    });
    this.map.addListener("dragend", this.onMove);
    this.map.addListener("zoom_changed", this.onMove);
  }

  async search({ city, food, query, area, start, limit }) {
    const options = {
      fields: ["id", "displayName", "primaryTypeDisplayName", "location", "formattedAddress"],
      language: this.language, maxResultCount: limit
    };
    let response;
    if (start && !query && !area) {
      response = await this.Place.searchNearby({
        ...options,
        locationRestriction: { center: GoogleGuide.point(start.pos), radius: 5000 },
        rankPreference: "DISTANCE",
        includedTypes: food ? ["restaurant", "cafe", "bakery", "food_court"]
          : ["tourist_attraction", "museum", "park", "art_gallery", "zoo", "aquarium"]
      });
    } else {
      const term = query || (food ? "restaurants and cafes" : "tourist attractions");
      if (area) options.locationRestriction = area;
      else if (start) options.locationBias = { center: GoogleGuide.point(start.pos), radius: 5000 };
      // A named village or district need not have the tourist_attraction type.
      if (query && food) options.includedType = "restaurant";
      response = await this.Place.searchByText({
        ...options, textQuery: area || start ? term : term + " in " + city + ", Thailand"
      });
    }
    return response.places.filter(p => p.location && p.displayName && p.id !== start?.place?.id).map(p => ({
      google: p, name: p.displayName, food, address: p.formattedAddress,
      pos: [p.location.lat(), p.location.lng()]
    }));
  }

  async details(record) {
    const fields = ["regularOpeningHours", "nationalPhoneNumber", "websiteURI", "googleMapsURI",
      "businessStatus", "priceLevel", "accessibilityOptions"];
    if (record.food) fields.push("hasOutdoorSeating", "hasTakeout", "servesVegetarianFood", "isReservable");
    const { place } = await record.google.fetchFields({
      fields
    });
    record.hours = place.regularOpeningHours?.weekdayDescriptions?.join("\n");
    record.phone = place.nationalPhoneNumber;
    record.website = place.websiteURI;
    record.mapsURL = place.googleMapsURI;
    record.status = place.businessStatus;
  }

  fit(points, zoom = 16) {
    if (points.length === 1) {
      this.map.setCenter(GoogleGuide.point(points[0]));
      this.map.setZoom(zoom);
      return;
    }
    const bounds = new this.Bounds();
    for (const point of points) bounds.extend(GoogleGuide.point(point));
    this.map.fitBounds(bounds, 48);
  }

  clearPins() {
    for (const pin of this.pins) pin.map = null;
    this.pins = [];
  }

  pin(pos, title, label, style, onClick) {
    const element = this.frame.contentDocument.createElement("span");
    element.className = "map-number " + style;
    element.textContent = label;
    const marker = new this.Marker({ map: this.map, position: GoogleGuide.point(pos), title });
    marker.append(element);
    if (onClick) marker.addListener("click", onClick);
    if (style !== "start-marker") this.pins.push(marker);
    return { remove() { marker.map = null; } };
  }

  pickStart(enabled) {
    if (!this.map) return;
    this.map.setOptions({ draggableCursor: enabled ? "crosshair" : null });
    if (enabled && this.map.getZoom() > 14) this.map.setZoom(14);
  }

  async route(start, destination, walking, signal) {
    const { Route } = await this.sdk.importLibrary("routes");
    if (signal.aborted) return;
    const { routes } = await Route.computeRoutes({
      origin: start.place || GoogleGuide.point(start.pos),
      destination: destination.google,
      travelMode: walking ? "WALKING" : "DRIVING",
      fields: ["path", "distanceMeters", "durationMillis", "warnings"]
    });
    const route = routes[0];
    if (signal.aborted || !route?.path?.length || !Number.isFinite(route.durationMillis) || !(route.distanceMeters > 0)) return;
    const line = new this.maps.Polyline({
      map: this.map, path: route.path, strokeColor: "#244dbc", strokeWeight: 6, strokeOpacity: .9
    });
    const bounds = new this.Bounds();
    for (const point of route.path) bounds.extend(point);
    bounds.extend(GoogleGuide.point(start.pos));
    bounds.extend(GoogleGuide.point(destination.pos));
    this.map.fitBounds(bounds, 48);
    return {
      layer: { remove() { line.setMap(null); } },
      distance: route.distanceMeters, duration: route.durationMillis / 1000,
      warning: route.warnings?.join(" ")
    };
  }
}
