# Kara Chroma's Proxy

Kara Chroma's Proxy has a Vite + React frontend and a separate Node.js Wisp relay. They are deployed independently.

## Project layout

- `src/` contains the frontend.
- `relay/` contains the Node.js Wisp relay used by Scramjet.
- `defaults.json` contains the built-in Wisp servers and homepage shortcuts.
- `dist/` is generated when the frontend is built. Don't edit it directly.

## Frontend hosting

Deploy the frontend as a **Vite (React)** project. This is a static site, not a Node server.

| Setting | Value |
| --- | --- |
| Framework preset | Vite (React) |
| Root directory | Repository root |
| Install command | `npm install` |
| Build command | `npm run build` |
| Output directory | `dist` |

Use the repository root so Vite can find `vite.config.ts`, `index.html`, and `defaults.json`.

## Backend hosting

Deploy the relay separately as a **Node.js** service. The backend lives in `relay/` and requires Node.js 22 or newer.

| Setting | Value |
| --- | --- |
| Framework / runtime | Node.js |
| Root directory | `relay` |
| Install command | `npm install` |
| Start command | `npm start` |
| Port | The host-provided `PORT` |

The relay's `package.json` already defines `npm start` as `node server.js`. The server binds to `0.0.0.0` and listens on the port supplied by the host. If the platform starts the service from the package's start script automatically, no separate build command is needed.

The host must support persistent WebSocket connections and HTTP Upgrade requests, and provide HTTPS so the frontend can connect over WSS.

The relay's WebSocket route is `/wisp/`. Use the WSS address exposed by your provider. The current Enzonic deployment uses `wss://kara-wisp.enzonic.dev/`; other providers may expose it at a URL ending in `/wisp/`.

## Local development

Run the frontend from the repository root:

```sh
npm install
npm run dev
```

Run the relay in a separate terminal:

```sh
cd relay
npm install
npm start
```

The relay uses port `8080` when `PORT` is not set.

## Useful checks

- Frontend build: `npm run build`
- Frontend lint: `npm run lint`
- Frontend type check: `npm run typecheck`
- Relay health endpoint: `https://your-relay-host/health`

A healthy relay returns JSON containing `"ok": true`. This checks the HTTP service, not the Wisp WebSocket connection itself. Test a real connection from Kara as well.

## Configuration

The root `defaults.json` file controls the built-in Wisp server list and shortcuts shown by the frontend. Keep it valid JSON. JSON does not allow trailing commas.

The relay accepts these environment variables:

| Variable | Purpose |
| --- | --- |
| `PORT` | Port assigned by the host. Defaults to `8080`. |
| `ALLOWED_ORIGINS` | Optional comma-separated list of exact frontend origins. |
| `WISP_TOKEN` | Optional shared token for Wisp connections. Leave unset for the current no-token setup. |

Don't put backend secrets in the frontend or in `defaults.json`.

## Notes

The old Cloudflare Worker in `worker/` is a separate, legacy HTTP/WebSocket proxy. It is not the Node.js Wisp relay used by the current Scramjet setup. For a new Kara Chroma deployment, use the Vite (React) frontend and the Node.js relay described above.
