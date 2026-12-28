# Flight Tracker

A single-page application (SPA) built with React, TypeScript, Vite, and Leaflet/OpenStreetMap for displaying recorded ADS-B flight tracks by location ID and days ago offset.  Developed by using AntiGravity since I do not have a lot of experience with UI front-ends.

## URL Format

```text
http://localhost:5173/Flights/[location id]/[days ago]
```

- `location id`: numeric location identifier (e.g., `166244`).
- `days ago`: optional non-negative integer offset (defaults to `0` when omitted, so `/Flights/166244` is equivalent to `/Flights/166244/0`).
- Route matching on `/Flights` is case-insensitive.
- Opening `/` provides a quick-launch form for entering a location ID and days ago offset.

## API Integration

On load, the app calls both endpoints in parallel:

- `GET /api/locations/{locationId}` — centers the map and supplies timezone metadata (`IanaTimeZone`, `WindowsTimeZone`).
- `GET /api/Flights/{locationId}/{daysAgo}` — returns the array of flights and their position tracks for that day.

In development and `npm run preview`, Vite proxies `/api` requests to `http://localhost:7071` (configured in `vite.config.ts`). This avoids browser CORS issues when running the Azure Functions host locally without CORS headers.

### Environment Variables

See `.env.example`:

- `VITE_API_PROXY_TARGET` (default: `http://localhost:7071`) — target for the Vite `/api` dev/preview proxy.
- `VITE_API_BASE_URL` (optional, unset by default) — set this (for example `http://localhost:7071`) when deploying or calling the API directly without a reverse proxy (requires CORS enabled on the API server).

## Running Locally

```powershell
cd c:\repos\flighttracker
npm install
npm run dev
```

Then open:

```text
http://localhost:5173/Flights/166244/7
```

## Production Build

```powershell
npm run build
npm run preview
```

## Features

- **OpenStreetMap + Leaflet** map auto-centered on the receiver location coordinates, with pulsing receiver marker and timezone popup.
- **Color-coded flight tracks** with chronological sorting of positions, start-point rings, toggleable intermediate waypoints, rotated heading aircraft markers, and optional callsign labels.
- **Interactive sidebar**: change location ID or days ago offset (with day-stepping arrows), refresh data, filter by callsign or Mode S hex code, sort flights, and view summary stats.
- **Flight detail panel**: selecting a flight highlights its track, zooms to fit, and shows metadata plus a clickable table of waypoints that pan/highlight on the map.
- **Resilient error handling**: gracefully handles missing (`null`) location responses, empty flight arrays, single-point flights, partial endpoint failures, and invalid routes.

## Implementation & Verification Notes

- **CORS & Local Proxy**: `flightsapi`'s `local.settings.json` does not define `Host.CORS`. Rather than modifying `flightsapi`, `vite.config.ts` proxies `/api/*` to `http://localhost:7071` during `npm run dev` and `npm run preview`. For direct cross-origin requests (without a reverse proxy), set `VITE_API_BASE_URL` and enable CORS on the API host.
- **Null Location Handling**: `GET /api/locations/{id}` returns HTTP `200 OK` with a JSON body of `null` when a location ID is not found. The API client detects `null` or missing coordinates and displays a clear warning instead of failing at render time.
- **Position Ordering & Single-Point Tracks**: Positions returned by the API are sorted chronologically by `Timestamp` before building the Leaflet polyline. Flights with only 1 valid position render an aircraft marker without attempting to draw a polyline.
- **Partial Failures**: The app fetches location and flight data with `Promise.allSettled`, so if one endpoint fails, the other still renders alongside an inline alert.
- **React StrictMode Behavior (Dev Only)**: In local development, React StrictMode mounts/unmounts components twice, which causes the initial `AbortController` cleanup to cancel the first pair of requests (`net::ERR_ABORTED`) before the second pair immediately completes with `200 OK`. This does not occur in production builds (`npm run build`).
- **UI Layout Note**: The bottom flight detail panel sits at `bottom: 66px` to clear Leaflet's bottom-right scale bar and OpenStreetMap attribution control.
- **Local Verification**: Verified live against `http://localhost:7071` for `/Flights/166244/7` (flight `N61677` / `A80875`, 2 positions, OpenStreetMap tiles, receiver marker centered at `47.62969, -122.09414`, `America/Los_Angeles`, detail panel & waypoint popup interaction), `/Flights/166244` (defaults to `Days Ago = 0`), and `/`. Production build (`tsc -b && vite build`) passes cleanly. Note: the final `bottom: 66px` spacing tweak was verified via build only, not re-checked in the browser.

## Deploying to the Cloud

> **Production setup (Option 2 — SWA Standard + .NET Managed Identity proxy):** This repository includes `public/staticwebapp.config.json`, a standalone .NET 10 isolated proxy in [`proxy/`](proxy/README.md), and GitHub Actions workflows in `.github/workflows/`. See [`proxy/README.md`](proxy/README.md) for the full Managed Identity, SWA linking, and `tracks.flightspotter.org` setup steps.

Because Vite produces static assets (`dist/`) and the API is a separate Azure Functions app (`flightsapi`), you have two main pieces to deploy and wire together.

### 1. Deploy the Backend API (`flightsapi`)

1. **Provision Azure resources**:
   - An **Azure Storage Account** (with Table Storage enabled) to replace local Azurite (`UseDevelopmentStorage=true`).
   - An **Azure Function App** (`.NET isolated` runtime matching `flightsapi.csproj`).
2. **Configure Function App settings**:
   - Set `AzureWebJobsStorage` to your Azure Storage Account connection string (or configure Managed Identity per your security setup).
   - Ensure the `Locations` and `Flights` tables exist (or confirm the app has permission to run `CreateIfNotExistsAsync()` on startup).
3. **Publish `flightsapi`** to the Function App (via Visual Studio, VS Code Azure Functions extension, `func azure functionapp publish`, or GitHub Actions).
4. **Note the Function App URL**, e.g. `https://<your-func-app>.azurewebsites.net`, and verify:
   - `GET https://<your-func-app>.azurewebsites.net/api/locations/166244`
   - `GET https://<your-func-app>.azurewebsites.net/api/Flights/166244/7`
5. **Enable CORS on the Function App** (required unless you proxy `/api` from the same origin):
   - In **Azure Portal → Function App → API → CORS**, add the exact origin of your deployed SPA (e.g., `https://<your-app>.azurestaticapps.net` or your custom domain). Avoid `*` if you later add authentication/credentials.

> **Important (API security & `local.settings.json`):** `flightsapi` endpoints currently use `AuthorizationLevel.Anonymous`. Before exposing them publicly, consider whether you need authentication (e.g., Azure Static Web Apps built-in auth, API Management, or Function keys) and rate limiting. Note that `local.settings.json` is not deployed to Azure—set CORS and storage settings in Azure App Settings.

### 2. Deploy the Frontend SPA (`flighttracker`)

> **Important:** Vite inlines `VITE_*` environment variables at **build time** (`npm run build`), not at runtime in the browser. Changing `VITE_API_BASE_URL` requires rebuilding and redeploying `dist/`.

#### Option A: Azure Static Web Apps (Recommended)

1. Push `c:\repos\flighttracker` to a GitHub repository.
2. Create an **Azure Static Web App** in the Azure Portal connected to that repo:
   - **App location**: `/`
   - **Output location**: `dist`
   - **API location**: leave blank if deploying `flightsapi` separately (or link the existing Function App under **APIs → Link** on the Standard plan to keep `/api/*` same-origin and avoid CORS).
3. **If calling `flightsapi` directly (not linked)**:
   - In your GitHub Actions workflow created by Azure Static Web Apps, pass `VITE_API_BASE_URL` as a build env var (for example from a repository variable/secret):
     ```yaml
     env:
       VITE_API_BASE_URL: https://<your-func-app>.azurewebsites.net
     ```
   - Make sure the SWA hostname is added to CORS on the Function App (Step 1.5).
4. **Configure SPA Fallback Routing (Critical for Deep Links)**:
   - Without fallback routing, directly opening or refreshing `/Flights/166244/7` will return `404` from the static host.
   - Add `public/staticwebapp.config.json` (Vite copies files in `public/` directly into `dist/`):
     ```json
     {
       "navigationFallback": {
         "rewrite": "/index.html",
         "exclude": ["/assets/*", "/api/*", "/*.{css,js,json,png,svg,ico,woff2}"]
       }
     }
     ```

#### Option B: Azure Storage Static Website, Vercel, Netlify, or Cloudflare Pages

1. Set the build command to `npm run build` and output directory to `dist`.
2. Set the build-time environment variable:
   ```text
   VITE_API_BASE_URL=https://<your-func-app>.azurewebsites.net
   ```
3. Configure SPA fallback so non-file routes serve `/index.html` with HTTP `200`:
   - **Azure Storage Static Website**: set **Error document path** to `index.html` (prefer Azure Front Door or CDN rewrite rules so deep links return HTTP `200` rather than `404`).
   - **Netlify**: add `public/_redirects` containing `/* /index.html 200`.
   - **Vercel**: add `vercel.json` with a rewrite from `/(.*)` to `/index.html` (excluding `/api/*` if proxying).
   - **Cloudflare Pages**: automatically serves `index.html` for SPA routes when no `404.html` is present.
4. Add the deployed frontend origin to the Function App's **CORS** allowed origins.

### 3. Production Notes & Post-Deployment Checklist

- **Verify deep links & hard refresh**: open `https://<your-spa-host>/Flights/166244/7` directly and refresh the page (`F5`)—confirm it loads the map instead of a `404`.
- **Verify default route**: open `https://<your-spa-host>/Flights/166244` and confirm `Days Ago` defaults to `0`.
- **Verify HTTPS**: ensure both the SPA and `flightsapi` use `https://` to prevent mixed-content blocking in browsers.
- **Verify `Flights` date calculation**: `flightsapi` looks up table partitions using the receiver location's `IanaTimeZone` (`FlightsTableService.GetFlightsAsync`), so ensure each location record in Azure Table Storage has a valid IANA time zone (e.g., `America/Los_Angeles`). Note also the partition key format in `flightsapi` (`InsertFlightsAsync` vs `GetFlightsAsync`) if any dates appear empty.
- **OpenStreetMap Tile Usage**: Public `tile.openstreetmap.org` servers are great for personal/low-volume use, but have a strict [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/) for heavier traffic. If usage grows, switch the tile URL in `src/components/FlightMap.tsx` to a commercial/managed OSM provider (e.g., MapTiler, Stadia Maps, Carto, or self-hosted tiles).
- **Custom Domain**: bind your custom domain in Azure Static Web Apps / your host, enable managed TLS, and add that domain to your Function App's CORS list.
