// Loaded as the Google Maps script by Playwright, without a network request.
(() => {
  const calls = window.googleCalls = { text: [], nearby: [], routes: [], details: [] };
  class Place {
    constructor(food) {
      this.id = food ? "cafe-id" : "gallery-id";
      this.displayName = food ? "Test café" : "Test gallery";
      this.primaryTypeDisplayName = food ? "Café" : "Gallery";
      this.formattedAddress = "Sample Street";
      this.location = { lat: () => food ? 13.71 : 13.72, lng: () => 100.51 };
      this.attributions = [{provider: "Test provider", providerURI: "https://example.org/"}];
    }
    static async searchByText(options) {
      calls.text.push(options);
      if (options.textQuery.startsWith("delay")) await new Promise(resolve => { window.resumeSearch = resolve; });
      if (options.textQuery.startsWith("fail")) throw new Error("Quota exceeded");
      if (options.textQuery.startsWith("Mae Kampong in Bangkok")) return { places: [] };
      return { places: [new Place(options.textQuery.startsWith("restaurants"))] };
    }
    static async searchNearby(options) {
      calls.nearby.push(options);
      return { places: [new Place(options.includedTypes.includes("restaurant"))] };
    }
    async fetchFields(options) {
      calls.details.push(options);
      this.regularOpeningHours = { weekdayDescriptions: ["Monday 9:00–17:00"] };
      this.nationalPhoneNumber = "02 000 0000";
      this.websiteURI = "https://example.org/gallery";
      this.priceLevel = "MODERATE";
      this.accessibilityOptions = { hasWheelchairAccessibleEntrance: true };
      if (options.fields.includes("hasTakeout")) this.hasTakeout = false;
      return { place: this };
    }
  }
  class Map {
    constructor(root) { this.root = root; this.events = {}; window.testMap = this; }
    setCenter() {}
    setZoom() {}
    getZoom() { return 16; }
    fitBounds() {}
    getBounds() { return { north: 14, south: 13, west: 100, east: 101 }; }
    addListener(name, handler) { this.events[name] = handler; }
    setOptions() {}
  }
  class AdvancedMarkerElement {
    constructor({ map, title }) {
      this.button = document.createElement("button");
      // Match the real map's single-result centering, away from map controls.
      this.button.style.cssText = "position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)";
      this.button.title = title;
      map.root.append(this.button);
    }
    append(marker) { this.button.append(marker); }
    addListener(name, handler) { this.button.addEventListener(name, handler); }
    set map(value) { if (!value) this.button.remove(); }
  }
  class Polyline {
    constructor({ map }) { this.setMap(map); }
    setMap(map) { window.polylineShown = Boolean(map); }
  }
  class Route {
    static async computeRoutes({ origin, destination, travelMode, fields }) {
      calls.routes.push({ origin: origin.id || origin, destination: destination.id, travelMode, fields });
      return { routes: [{ path: [{}, {}], distanceMeters: 1400, durationMillis: 960000, warnings: ["Check footpath"] }] };
    }
  }
  const libraries = {
    core: { LatLngBounds: class { extend() {} } },
    maps: { Map, Polyline }, marker: { AdvancedMarkerElement }, places: { Place }, routes: { Route }
  };
  window.google = { maps: { importLibrary: async name => libraries[name] } };
  window[new URL(document.currentScript.src).searchParams.get("callback")]();
})();
