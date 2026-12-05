# Persisto

Persisto is a real-time, cross-device workspace continuity platform. It includes authenticated workspaces, a dashboard with editable widgets, explicit state capture, an IndexedDB outbox for offline work, and Socket.IO updates across active devices.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- MongoDB is optional for the health endpoint and can be started locally for database connectivity

## Setup

From the repository root, install each workspace's dependencies:

```powershell
npm install
npm install --prefix client
npm install --prefix server
```

Copy the example environment files and adjust values as needed:

```powershell
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

`MONGODB_URI` defaults to a local MongoDB URL. The API still starts if MongoDB is unavailable; the health response reports the connection state. `CORS_ORIGINS` is a comma-separated allow-list for direct cross-origin API calls; the Vite development proxy does not require CORS. Keep actual credentials in ignored `.env` files.

The API loads `server/.env` relative to its source file, including when started from the repository root. `JWT_SECRET` must contain at least 32 random characters; restart the API after changing it. A local secret is configured in the ignored `server/.env` for this checkout.

Authentication uses bcrypt password hashes, short-lived JWT access cookies, and rotating opaque refresh cookies. Set `JWT_SECRET` to at least 32 random characters. Production enables `Secure` cookies by default; set `COOKIE_SAME_SITE` and `COOKIE_SECURE` to match the deployment topology. Auth endpoints are rate limited in-process, so multi-instance deployments should use a shared limiter store.

The client exposes `/login`, `/register`, and the protected dashboard. Authentication cookies are HttpOnly and are not persisted in browser storage. Workspace changes are cached in IndexedDB and synchronized through the durable operation outbox; active devices receive committed updates through Socket.IO.

## Run

Start the Vite client and Express API together:

```powershell
npm run dev
```

The client is available at http://localhost:5173 and the API at http://localhost:3000. Vite forwards `/api` requests to the API. Check the endpoint at http://localhost:3000/api/health or through the client at http://localhost:5173/api/health.

Separate commands are available as `npm run dev:client` and `npm run dev:server`. Use `npm run build` and `npm run lint` for client validation. Server tests run with `npm test --prefix server`; the realtime synchronization integration test is `node --test src/tests/realtime.test.js` from `server`.

## Structure

```text
Persisto/
  client/                 React, Vite, Tailwind CSS
  server/                 Express API and Mongoose connection
    src/config/           Database setup
    src/middleware/       Centralized error handling
    src/routes/           API routes
  docs/                   Project notes
  README.md
  package.json            Root development scripts
```

See [docs/architecture.md](docs/architecture.md) for the initial runtime boundaries.
