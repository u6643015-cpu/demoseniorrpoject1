# Twar Mal Travel & Tour

A responsive luxury travel website for customizable journeys across Thailand.

## Website

The deployable static website is built into `dist/`. GitHub Actions builds and publishes it to GitHub Pages whenever changes are pushed to `main`.

## Local preview

Run these commands from the repository root for a frontend preview.

```sh
npm install
npm run dev
```

This builds the static site into `dist/` and serves it at `http://localhost:4173`. The admin dashboard is available at `http://localhost:4173/admin.html`.

## Current scope

- 23 Thailand destinations
- 207 categorized hotel examples and 32 vehicle choices
- 1-day, 3-day, 7-day, 14-day, and custom-duration journeys
- Budget-aware hotel, activity, dining, travel-style, and transportation suggestions
- Capacity-aware room and vehicle quantities with transparent price breakdowns
- Adult, child, and senior party planning with accessibility preferences
- Editable, destination-aware day-by-day itinerary suggestions
- Self-drive car and motorcycle options
- English/Thai trip planner, budget guidance, itinerary, and booking review
- Clear estimate-versus-final-quotation language and prototype policy sections
- Frontend-only admin dashboard at `/admin.html` with browser-local booking, hotel, vehicle, package, and content controls
- Login and signup pages backed by the optional MongoDB account API
- Responsive mobile and desktop layouts
- English and Thai traveler dashboard with trip drafts, test booking requests and profile settings

## Plan a trip

Choose a destination or **Plan my trip**. Use the numbered steps to jump between trip details, budget, stay and transport, meals, and the itinerary. The planner updates the group estimate and the price per traveler as you edit. On phones, tap **Estimate** at the bottom to open or close the breakdown.

Pick a date in **Itinerary** to edit that day. **Add from map** lets you choose a stop and time slot. Use **Find restaurants** in **Meals** to add a meal. The planner asks before replacing edited days or removing them when you shorten a trip.

**Save trip** works before you enter a budget. To review, enter a budget range and choose **Review trip** from the itinerary. **Print itinerary** opens the browser print dialog with travel details and estimates. Choose a PDF destination there to keep an offline copy. Checkout fields are excluded.

## Explore the map

Open **Map** in the main navigation and select a destination. The planner also has map buttons for its selected destination. You can use the map without signing in.

- Choose **EN** or **ไทย** on the map. It starts in the site language. Changing the map language leaves the planner alone. The local guide accepts English or Thai searches in either mode. Names and addresses without a translation keep their source spelling.
- Try **Mae Kampong**, **Mae Kam Pong**, or **แม่กำปอง**. When a name has no match in the selected guide, the map can suggest places from the other 22 guides. Choose a result to open its map. From a trip, change the destination in the planner first. Clear an area or starting point to search across guides.
- Search attractions or restaurants and cafés by name, nearby street, category or cuisine. The list and map show one page of results at a time. Choose a grouped pin to see the places at that point. After moving the map, use **Search this area** to narrow the results.
- Select a place to see its details. **Nearby restaurants** sorts food venues by straight-line distance and sets the attraction as the start. The reverse works from a restaurant. **Near me** uses browser location permission and works on HTTPS or localhost.
- Under **Directions**, choose a starting pin or your location, select walking or driving, and press **Show route**. The map draws the route and estimates distance and time. Use **Navigate in Google Maps** for turn-by-turn navigation. Some islands and entrances have no suitable road or footpath.
- **Add to trip** sets an itinerary slot or meal. You can then use **Save trip** in the planner. OpenStreetMap stops use the place name. For Google results, enter your own label for the stop. Your current location and route geometry stay out of the account API.

### Try Google Maps locally

1. Start the site with `npm run dev` and open [the local preview](http://127.0.0.1:4173/).
2. Choose **Map** and change **OpenStreetMap** to **Google Maps**. The setup form is only available on localhost and loopback addresses.
3. Sign in with a personal Google account and [get a Maps Demo Key](https://developers.google.com/maps/demo-key). Accept Google's terms yourself. The demo is for testing, with daily limits and no billing setup.
4. Enter the key in **Maps Demo Key** and select **Connect Google Maps**. The form clears and the key is used for the current page until you reload. Keep the key out of chat, Git and screenshots.

Select a destination or category to search. Use **Search** or press Enter to run a keyword query. **Near me** and **Nearby restaurants** use a 5 km radius for nearby searches without a keyword. Google provides place names, addresses, opening hours, phone numbers and websites when available. Photos and reviews open in Google Maps. Select **Directions** for walking or driving estimates. If Google fails to load or a search fails, the app opens the OpenStreetMap guide. Switching providers clears the current search, route and start point.

For repeated local testing, you can put `GOOGLE_MAPS_BROWSER_KEY=your_browser_key` in a Git-ignored `.env.local` at the repository root and rebuild. Google Maps then opens by default. To remove it, delete that setting and rebuild. The build writes the browser key to `dist/map-config.json`, which is ignored by Git and **visible to anyone who can open the site**. Never use a server key here. Keep the demo build local.

For a hosted build, the optional Actions secret `GOOGLE_MAPS_BROWSER_KEY` supplies a public browser key. Without it, visitors use the OpenStreetMap guide. Before using a regular Google Cloud key, enable the [Maps JavaScript API](https://developers.google.com/maps/documentation/javascript/get-api-key), [Places API (New)](https://developers.google.com/maps/documentation/javascript/place-search) and [Routes API](https://developers.google.com/maps/documentation/javascript/routes/overview). Follow [Google's key restrictions](https://developers.google.com/maps/api-security-best-practices) for your website and APIs, configure quotas and check pricing. This prototype uses Google's sample map ID. Review map configuration and terms before launch.

### OpenStreetMap data and services

The Chiang Mai guide includes places within 46 km of the city center, including [Mae Kampong Village](https://www.tourismthailand.org/attraction/mae-kampong-village). It also groups listings within 1.2 km of the village pin under the village name for search. This is a proximity hint. The guide is limited to its mapped areas and available listings.

The guide covers the areas around 23 destinations. It uses a December 28, 2026 [Geofabrik Thailand extract](https://download.geofabrik.de/asia/thailand.html) from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The derived database in `front-end/web/places` is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Each file includes the snapshot date. Street hints and area centers are approximate. Some places lack hours, prices, contact details or other fields. Check details with the venue. Photos and reviews open in Google Maps.

The build bundles Leaflet, MapLibre GL JS and its Leaflet adapter. It serves the guide by destination and builds a local search index for cross-destination suggestions. Normal builds need no Python or map keys. To refresh the data, install the Python package `osmium` and run `python3 scripts/extract-places.py /path/to/thailand.osm.pbf`, then rebuild and run the guide check.

English mode loads the [OpenFreeMap Liberty style and vector tiles](https://openfreemap.org/quick_start/) on demand. It prefers English names, then Latin spellings, then the original label. Thai mode uses standard OpenStreetMap tiles with local labels. These also provide a fallback when the English layer or WebGL 2 is unavailable. In the optional Google Maps mode, choose a language from the results view. This reloads the map and repeats the search in a separate document because Google [sets the language at script load](https://developers.google.com/maps/documentation/javascript/localization). Map loads and searches may count toward your usage.

The map loads [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/) on demand. **Show route** sends both points to the [FOSSGIS OSRM service](https://routing.openstreetmap.de/about.html), which logs requests. The client spaces route calls by at least one second. These shared services are for light prototype use. For a public launch, arrange dedicated providers with appropriate capacity and privacy terms. The itinerary and place directory can still be used if the external map or routing service is unavailable.

## Try the traveler dashboard

Start the API and site using the instructions below. Use sample traveler information.

1. Open the planner and choose **Save trip**. You can leave the budget empty. Sign in or create an account in the dialog if prompted.
2. Select your name in the navigation to open **My trips**. Choose **Edit trip** to reopen a plan, then **Save changes** to update it. Estimates are recalculated when you reopen a trip.
3. Enter the budget range and choose **Review trip** from the itinerary. **Save test booking request** creates a separate copy under **My bookings**. You can view the itinerary or cancel a pending request. Later edits to the draft leave the request unchanged.
4. Under **My profile**, update your display name or change your password. Your sign-in email is read-only.

The API stores drafts and test requests in the `trips` collection, scoped to the signed-in account. Saved data includes dates, traveler counts, accommodation, transportation, meals, budgets, itinerary, accessibility notes and special requests. The test checkout is separate and card fields are excluded from the API. Test requests make no reservations, send no notifications and do not appear in the browser-only admin demo. Live inventory and payment processing are outside this prototype.

## Account and trip API

The login and signup pages use the Express API in `backend/` and the official MongoDB Node.js driver to connect directly to Atlas. Accounts are stored in the `users` collection in the configured database, passwords are hashed with bcrypt, and signed-in sessions use an HttpOnly cookie. Email verification and password recovery are not included yet.

For local development, create a MongoDB database, copy `backend/.env.example` to `backend/.env`, set `MONGODB_URI`, set `MONGODB_DB` to the exact Atlas database containing `users`, and set a private random `JWT_SECRET` of at least 32 bytes. Keep `.env` private and never commit real credentials. If the URI has no database path, `MONGODB_DB` is required.

Start the API in one terminal. On startup the API creates indexes for accounts and saved trips.

```sh
npm --prefix backend install
npm --prefix backend run dev
```

In another terminal, build and preview the website. With no origin configured, localhost and 127.0.0.1 use port 5001 on the same hostname.

```sh
npm install
npm run dev
```

For GitHub Pages, deploy the backend separately over HTTPS, configure its MongoDB URI, JWT secret, and exact frontend origin, then add the backend's public origin as the repository Actions variable `AUTH_API_ORIGIN`. Re-run the Pages workflow after setting the variable. For reliable production cookies, use a custom domain or same-origin reverse proxy for the API. Browsers may block cookies when the frontend and API are on unrelated sites. Avoid using real customer credentials until the hosting, database, privacy, and security setup has been reviewed.

## Quality checks

Run the catalogue, markup, pricing and API checks after installing dependencies.

```sh
npm run build
node tests/audit.mjs
node tests/places-audit.mjs
node tests/admin-audit.mjs
node --test tests/auth-api.test.cjs
node tests/auth-ui-audit.mjs
```

The browser tests use installed Chrome or the executable specified by `CHROME_PATH`. They exercise the built site and local Express API with isolated in-memory collections. They require no Atlas credentials or running preview server.

```sh
node --test tests/browser.test.mjs
```

To verify hosted font and image dependencies with internet access, run the asset check.

```sh
node tests/check-assets.mjs
```
