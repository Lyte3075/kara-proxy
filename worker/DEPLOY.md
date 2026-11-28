# Legacy Cloudflare Worker

This folder contains an older Cloudflare Worker proxy implementation. It is separate from the Node.js Wisp relay used by the current Kara + Scramjet setup.

For a new deployment, use the current split:

- **Frontend:** deploy the repository root with the **Vite (React)** framework preset.
- **Backend:** deploy `relay/` as a **Node.js** service. Follow [the relay deployment guide](../relay/README.md).

The Worker described here is not required for the current Wisp relay, and deploying it will not replace the Node.js service.

## If you still need the legacy Worker

The Worker source is `worker/worker.js`. It implements the older HTTP proxy and WebSocket proxy routes. It does not implement the Wisp protocol endpoint used by the current Scramjet configuration.

To deploy it for an older setup:

1. Open the Cloudflare dashboard and create a Worker.
2. Copy the contents of `worker/worker.js` into the Worker editor.
3. Deploy it and note the resulting `workers.dev` URL.
4. Use it only with a frontend version that is specifically configured for this legacy Worker API.

Do not enter this Worker URL as Kara's Wisp server. Current Wisp connections must go to the Node.js relay in `relay/`.
