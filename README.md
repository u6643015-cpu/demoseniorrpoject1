# Twar Mal Travel & Tour

A responsive luxury travel website for customizable journeys across Thailand.

## Website

The deployable static website is built into `dist/`. GitHub Actions builds and publishes it to GitHub Pages whenever changes are pushed to `main`.

## Local preview

Run from the repository root:

```sh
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
- Account access through the configured authentication API, plus frontend booking, pricing, and test-checkout previews

The planner and admin workspace are still frontend prototypes; their sample changes are stored only in the current browser. Account login and signup require the separately configured backend described below. Persistent bookings, live inventory, card processing, and production legal review are not included.

## Account sign-in and signup

The login and signup pages use the Express API in `backend/` and the official MongoDB Node.js driver to connect directly to Atlas. Accounts are stored in the `user_login` collection in the configured database, passwords are hashed with bcrypt, and signed-in sessions use an HttpOnly cookie. Email verification and password recovery are not included yet.

For local development, create a MongoDB database, copy `backend/.env.example` to `backend/.env`, set `MONGODB_URI`, set `MONGODB_DB` to the exact Atlas database containing `user_login`, and set a private random `JWT_SECRET` of at least 32 bytes. Keep `.env` private; never commit real credentials. If the URI has no database path, `MONGODB_DB` is required.

In one terminal, start the API:

```sh
npm --prefix backend install
npm --prefix backend run dev
```

In another terminal, build and preview the website against the local API:

```sh
AUTH_API_ORIGIN=http://localhost:5001 npm run dev
```

For GitHub Pages, deploy the backend separately over HTTPS, configure its MongoDB URI, JWT secret, and exact frontend origin, then add the backend's public origin as the repository Actions variable `AUTH_API_ORIGIN`. Re-run the Pages workflow after setting the variable. For reliable production cookies, use a custom domain or same-origin reverse proxy for the API; browsers may block cookies when the frontend and API are on unrelated sites. Avoid using real customer credentials until the hosting, database, privacy, and security setup has been reviewed.

## Quality checks

Run the full catalogue, markup, and calculation matrix:

```sh
npm run build
node tests/audit.mjs
node tests/admin-audit.mjs
node --test tests/auth-api.test.cjs
node tests/auth-ui-audit.mjs
```

With internet access, verify every hosted font and image dependency:

```sh
node tests/check-assets.mjs
```
