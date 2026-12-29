// Leaflet owns the pins, viewport and route. Switch only its basemap so that
// changing languages never discards a search or sends another routing request.
class MapLabels {
  constructor(map) {
    this.map = map;
    this.version = 0;
    const credits = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM</a>';
    this.localTiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, keepBuffer: 1, zIndex: 1, attribution: credits
    });
    this.vectorCredits = '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> · ' + credits;
    this.notice = document.getElementById("map-notice");
    this.status = document.getElementById("map-status");
    this.retry = document.getElementById("map-retry");
    this.retry.onclick = () => {
      if (this.tileError) this.localTiles.redraw();
      this.set(this.language);
    };

    this.localTiles.on("loading", () => {
      this.receivedTile = false;
      clearTimeout(this.tileTimer);
      this.tileTimer = setTimeout(() => {
        if (!this.receivedTile) this.tileFailed();
      }, 7500);
    });
    this.localTiles.on("tileload", () => {
      if (this.receivedTile) return;
      clearTimeout(this.tileTimer);
      this.receivedTile = true;
      this.tileError = false;
      this.updateStatus();
    });
    this.localTiles.on("load", () => {
      if (!this.receivedTile) this.tileFailed();
    });
    this.localTiles.on("remove", () => {
      clearTimeout(this.tileTimer);
      this.tileError = false;
    });
  }

  tileFailed() {
    clearTimeout(this.tileTimer);
    this.tileError = true;
    this.updateStatus();
  }

  updateStatus() {
    if (this.map.getContainer().hidden) return;
    const thai = this.language === "th";
    let message = "";
    if (this.tileError) {
      message = thai ? "โหลดถนนไม่ได้ ยังดูสถานที่ได้" : "Streets unavailable. Place details still work.";
    } else if (this.pending && !this.map.hasLayer(this.localTiles)) {
      message = "Loading map…";
    } else if (!thai && !this.pending && !this.vector) {
      message = "Using local street labels.";
    }
    this.status.textContent = message;
    this.retry.textContent = thai ? "ลองอีกครั้ง" : "Retry map";
    this.retry.hidden = !this.tileError && (this.pending || !this.supported);
    this.notice.hidden = !message;
  }

  static loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  static async englishStyle() {
    const response = await fetch("https://tiles.openfreemap.org/styles/liberty", { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Style unavailable");
    const style = await response.json();
    // Change name labels only. Route numbers and road shields use other fields.
    let hasNames = false;
    for (const layer of style.layers) {
      const field = layer.layout?.["text-field"];
      if (layer.type !== "symbol" || !field || !JSON.stringify(field).includes('"name')) continue;
      hasNames = true;
      layer.layout["text-field"] = ["coalesce", ...["name:en", "name_en", "name:latin", "name"].map(key => ["get", key])];
    }
    if (!hasNames) throw new Error("No name labels in this style");
    if (!window.maplibregl) await MapLabels.loadScript("maplibre/maplibre-gl.js");
    if (!L.maplibreGL) await MapLabels.loadScript("maplibre/leaflet-maplibre-gl.js");
    return style;
  }

  stopWaiting() {
    clearTimeout(this.previewTimer);
    clearTimeout(this.timeout);
    this.pending = false;
  }

  // The style, scripts, tile metadata, tiles and fonts can fail independently.
  // Keep a usable Leaflet layer until MapLibre actually paints the new view.
  waitForStreets() {
    if (this.pending) return;
    this.pending = true;
    this.previewTimer = setTimeout(() => {
      this.localTiles.addTo(this.map);
      this.updateStatus();
    }, 900);
    this.timeout = setTimeout(() => this.showLocal(), 8000);
  }

  showLocal() {
    this.version++;
    this.stopWaiting();
    if (this.vector) {
      const layer = this.vector;
      this.vector = null;
      this.map.removeLayer(layer);
    }
    this.localTiles.addTo(this.map);
    this.updateStatus();
  }

  canRender() {
    // WebGL may be exposed by the browser but disabled by the graphics driver.
    if (this.supported === undefined) {
      const context = document.createElement("canvas").getContext("webgl2");
      this.supported = !!context;
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    }
    return this.supported;
  }

  async set(language) {
    this.language = language;
    if (language === "th") return this.showLocal();
    if (this.vector || this.pending) return this.updateStatus();
    const version = ++this.version;
    try {
      if (!this.canRender()) return this.showLocal();
      this.waitForStreets();
      this.updateStatus();
      this.style ??= MapLabels.englishStyle();
      const style = await this.style;
      await new Promise(resolve => this.map.whenReady(resolve));
      if (version !== this.version) return;
      const layer = L.maplibreGL({
        style, attributionControl: { customAttribution: this.vectorCredits },
        interactive: false, keyboard: false, trackResize: false
      });
      this.vector = layer.addTo(this.map);
      const gl = layer.getMaplibreMap();
      const fallback = () => {
        if (this.vector === layer) this.showLocal();
      };
      let receivedData = false;
      let errors = 0;
      gl.on("sourcedata", event => {
        if (event.sourceId === "openmaptiles" && event.tile) receivedData = true;
      });
      gl.on("movestart", () => {
        if (this.vector === layer) this.waitForStreets();
      });
      gl.on("idle", () => {
        if (this.vector !== layer || !receivedData) return;
        if (errors) return fallback();
        this.stopWaiting();
        this.localTiles.remove();
        this.updateStatus();
      });
      gl.on("error", event => {
        if (event.sourceId === "openmaptiles" && (!event.tile || ++errors >= 3)) fallback();
      });
      gl.on("webglcontextlost", fallback);
    } catch {
      this.style = null;
      if (version === this.version) this.showLocal();
    }
  }
}
