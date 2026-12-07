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
- Responsive mobile and desktop layouts
- Safe frontend account, booking, pricing, and test-checkout previews

This is a frontend-only demonstration. The admin workspace stores its sample changes in the current browser only. Secure authentication, persistent bookings, live inventory, card processing, and production legal review are required before accepting real customer payments.

## Quality checks

Run the full catalogue, markup, and calculation matrix:

```sh
npm run build
node tests/audit.mjs
node tests/admin-audit.mjs
```

With internet access, verify every hosted font and image dependency:

```sh
node tests/check-assets.mjs
```
