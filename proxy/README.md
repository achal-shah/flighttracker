# Flight Tracker Proxy (`.NET 10` Isolated Azure Functions)

This standalone Function App acts as the **Bring-Your-Own (BYO) backend** linked to **Azure Static Web Apps (Standard)**. It lets unauthenticated users browse `tracks.flightspotter.org` while authenticating server-to-server to the protected `flightsapi` Function App in the same Microsoft Entra ID tenant using **Managed Identity** (via `ManagedIdentityCredential`).

## Endpoints Exposed

Only read-only routes matching `src/api.ts` are forwarded (with strict numeric input validation):

- `GET /api/locations/{locationId}`
- `GET /api/Flights/{locationId}/{daysAgo}`
- `GET /api/Flights/{locationId}/{daysAgo}/{hour}` (`hour`: `0`–`23`)

Responses with HTTP `200` are briefly cached in memory (`IMemoryCache`) to reduce upstream load:
- Locations: `300s` default (`FlightsApi__LocationCacheSeconds`)
- Flights (`daysAgo == 0`): `30s` default (`FlightsApi__TodayFlightsCacheSeconds`)
- Flights (`daysAgo > 0`): `300s` default (`FlightsApi__HistoricalFlightsCacheSeconds`)

If the upstream API returns `401 Unauthorized`, the cached bearer token is invalidated and the request is retried once.

---

## Configuration (App Settings)

| Setting | Required | Description |
| --- | --- | --- |
| `FlightsApi__BaseUrl` | Yes | Base URL of `flightsapi`, e.g. `https://<flightsapi-app>.azurewebsites.net` |
| `FlightsApi__Scope` | Yes (unless `DisableAuth=true`) | Entra ID scope for `flightsapi`, e.g. `api://<flightsapi-app-id>/.default` |
| `FlightsApi__ManagedIdentityClientId` | No | Client ID of a **user-assigned** Managed Identity. Leave empty to use a **system-assigned** Managed Identity. |
| `FlightsApi__DisableAuth` | No (`false`) | Local dev only (set `true` against an unauthenticated local `flightsapi`). Keep `false` in Azure. |
| `FlightsApi__TimeoutSeconds` | No (`30`) | Upstream HTTP timeout (clamped to `5`–`120` seconds). |
| `FlightsApi__LocationCacheSeconds` | No (`300`) | Cache TTL for `GET /api/locations/{id}`. |
| `FlightsApi__TodayFlightsCacheSeconds` | No (`30`) | Cache TTL for `GET /api/Flights/{id}/0`. |
| `FlightsApi__HistoricalFlightsCacheSeconds` | No (`300`) | Cache TTL for `GET /api/Flights/{id}/{daysAgo}` where `daysAgo > 0`. |

> **Note:** `Program.cs` uses `ManagedIdentityCredential` directly (no `DefaultAzureCredential` probing chain), which is faster and stricter in Azure. If you want to test against Azure `flightsapi` from your local machine, add an `AzureCliCredential` branch for Development or run against a local unauthenticated `flightsapi` with `FlightsApi__DisableAuth=true`.

---

## Local Development

1. Copy `local.settings.example.json` to `local.settings.json` (gitignored).
2. Configure `FlightsApi__BaseUrl`:
   - **Against local unauthenticated `flightsapi`:** set `FlightsApi__BaseUrl` to `http://localhost:7071` and `FlightsApi__DisableAuth` to `true`.
   - **Against Azure `flightsapi`:** `ManagedIdentityCredential` only runs in Azure; switch to `AzureCliCredential` locally (for example, gated by `builder.Environment.IsDevelopment()` in `Program.cs`) and run `az login` in the same tenant.
3. Start the proxy on port `7072` (configured in `local.settings.example.json`):
   ```powershell
   cd c:\repos\flighttracker\proxy
   func start
   ```
4. Point the Vite dev proxy at it:
   ```powershell
   $env:VITE_API_PROXY_TARGET="http://localhost:7072"
   npm run dev
   ```

---

## Azure Setup (Option 2: SWA Standard + BYO Function App)

### 1. Deploy the Proxy Function App

Create an Azure Function App (**.NET 10 isolated**, Linux or Windows, Flex Consumption or Consumption plan) and enable **System-assigned Managed Identity**:

- **Portal:** Function App → **Identity** → System assigned → **On** (note the **Object (principal) ID**).
- **Or CLI:**
  ```powershell
  az functionapp identity assign `
    --resource-group <rg-name> `
    --name <proxy-func-app-name>
  ```

Set the required App Settings on the proxy Function App (`FlightsApi__BaseUrl`, `FlightsApi__Scope`).

### 2. Authorize the Proxy Identity to Call `flightsapi`

In **Microsoft Entra ID → App registrations → `<flightsapi-app>`**:

1. Under **Expose an API**, verify the **Application ID URI** (e.g., `api://<client-id>`). This gives you `FlightsApi__Scope` = `api://<client-id>/.default`.
2. **Option A (Recommended — App Roles):**
   - Add an app role (e.g., `Flights.Read`) with **Allowed member types** = `Applications`.
   - Assign that role to the proxy Function App's Managed Identity (via `az rest` / Microsoft Graph or Enterprise Application assignments), and enforce it in `flightsapi`.
3. **Option B (If using App Service Authentication / Easy Auth only):**
   - Ensure the proxy Function App's Managed Identity client/app ID is permitted by `flightsapi`'s authentication configuration (e.g. allowed client applications / token validation rules).

### 3. Link the Proxy to Azure Static Web Apps (Standard)

1. Ensure the Static Web App is on the **Standard** plan (required for BYO Functions).
2. In **Azure Portal → Static Web App → APIs → Link**, select your proxy Function App.
   - SWA automatically proxies `/api/*` from `tracks.flightspotter.org` to this Function App on the same origin (no CORS needed).
   - **Important:** Do **not** set `VITE_API_BASE_URL` in the frontend build.
3. All HTTP triggers in `ProxyFunctions.cs` use `AuthorizationLevel.Anonymous` because SWA forwards requests without a function key. Once linked, verify that Azure Static Web Apps protects direct access to the Function App (linking configures an App Service authentication / access restriction policy for SWA traffic).

### 4. Configure `tracks.flightspotter.org`

Because `tracks.flightspotter.org` is a subdomain, it does not affect `flightspotter.org`:

1. In **Azure Portal → Static Web App → Custom domains → Add → Custom domain on other DNS**, enter `tracks.flightspotter.org`.
2. At your DNS provider, create a `CNAME` record:
   - **Host:** `tracks`
   - **Target:** `<your-swa-name>.azurestaticapps.net` (exact value shown in the Azure Portal)
3. Click **Validate + add**. Azure automatically provisions and renews a free managed TLS certificate.

### 5. GitHub Actions Secrets & Variables

For `.github/workflows/deploy-swa.yml`:
- **Secret:** `AZURE_STATIC_WEB_APPS_API_TOKEN`

For `.github/workflows/deploy-proxy.yml` (uses OIDC federated credentials auto-created by Azure Deployment Center for `flightsapiproxy`):
- **Secrets:** `AZUREAPPSERVICE_CLIENTID_*`, `AZUREAPPSERVICE_TENANTID_*`, `AZUREAPPSERVICE_SUBSCRIPTIONID_*` (already configured in `.github/workflows/deploy-proxy.yml`)
