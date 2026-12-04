# Persisto

Persisto is a real-time, cross-device workspace continuity platform. This repository currently contains the project foundation only; application features have not been implemented.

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

## Run

Start the Vite client and Express API together:

```powershell
npm run dev
```

The client is available at http://localhost:5173 and the API at http://localhost:3000. Vite forwards `/api` requests to the API. Check the endpoint at http://localhost:3000/api/health or through the client at http://localhost:5173/api/health.

Separate commands are available as `npm run dev:client` and `npm run dev:server`. Use `npm run build` and `npm run lint` for client validation.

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