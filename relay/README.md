# Kara Wisp relay

This folder contains the Node.js backend used by Kara's Scramjet frontend. It accepts Wisp WebSocket connections and exposes an HTTP health endpoint.

Use a **Node.js** hosting option for this service. It is separate from the frontend, which should be deployed from the repository root with the **Vite (React)** framework preset.

## Deploy the backend

Connect the `Lyte3075/kara-proxy` repository to a host that supports Node.js 22 or newer and persistent WebSocket connections.

| Setting | Value |
| --- | --- |
| Framework / runtime | Node.js |
| Root directory | `relay` |
| Install command | `npm install` |
| Start command | `npm start` |
| Build command | Leave blank |
| Output directory | Leave blank |
| Node version | 22 or newer |
| Port | Use the port provided by the host |

The `package.json` in this folder already has a start script that runs `node server.js`. Most Node.js hosts detect and run this script automatically. If the dashboard has no separate Start Command field, that's fine. The host should use the `start` script from `package.json`.

The server listens on `0.0.0.0` and uses the provider's `PORT` environment variable. It falls back to port `8080` for local use.

## Enzonic setup

For an Enzonic Node.js deployment, use:

| Setting | Value |
| --- | --- |
| Framework | Node.js |
| Root directory | `relay` |
| Install command | `npm install` |
| Build command | Leave blank |
| Output directory | Leave blank |

The relay's `package.json` supplies the `npm start` script. Enzonic should start the service from that script and provide its assigned `PORT`.

Don't set the root directory to the repository root for this service. The backend's package file and server entry point are inside `relay/`.

## Connect Kara to the relay

The relay handles Wisp WebSocket upgrades at `/wisp/`. Use the WSS address exposed by your provider.

Examples:

- Enzonic: `wss://kara-wisp.enzonic.dev/`
- A provider that routes the WebSocket under the path: `wss://your-service.example/wisp/`

Use the exact address that works for your deployment. The root URL and `/wisp/` URL are not interchangeable unless the host or application is configured to route both.

## Check that it is running

Open `https://your-service.example/health`. A healthy service responds with JSON similar to:

```json
{
  "ok": true,
  "service": "kara-wisp-relay",
  "protocol": "wisp",
  "websocketPath": "/wisp/"
}
```

This confirms the HTTP server is responding. Test an actual Wisp connection from Kara as well, because the health endpoint does not test WebSocket upgrades.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | Provider-dependent | Port assigned by the host. Defaults to `8080`. |
| `ALLOWED_ORIGINS` | Optional | Comma-separated exact frontend origins, without paths or trailing slashes. |
| `WISP_TOKEN` | Optional | Shared token required on Wisp connection URLs. Leave unset for the current no-token setup. |

If you set `ALLOWED_ORIGINS`, include the exact origin of the deployed Kara frontend. An origin contains the scheme and hostname, for example `https://kara.example`.

## Hosting requirements

The provider needs to:

- Run Node.js 22 or newer.
- Keep the Node.js process running.
- Support WebSocket connections and HTTP Upgrade requests.
- Provide HTTPS for the service.
- Pass the assigned port through `PORT`.

A host that only serves static files cannot run this relay.

## Security

A relay without `WISP_TOKEN` is reachable by anyone who knows its address. Origin filtering helps restrict browser use, but it is not authentication because non-browser clients can forge the Origin header.

The relay blocks private, loopback, and direct-IP destinations, allows destination ports 80 and 443, and limits concurrent streams. Don't treat those restrictions as a substitute for access control if you make the relay public.
