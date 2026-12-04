# Initial Architecture

The client is a React application served by Vite. During development, Vite proxies `/api` requests to the Express server, so the browser uses a same-origin API path. `VITE_API_URL` can be set for deployments where a direct API origin is required; the server must allow that exact origin in `CORS_ORIGINS`.

The Express application is separated into route, middleware, and configuration modules. Mongoose connects when `MONGODB_URI` is supplied. Database connection failures are logged without preventing the API's health endpoint from starting.

Only the health endpoint and setup status screen are included at this stage. Authentication, workspace persistence, realtime transport, and continuity behavior are intentionally out of scope until approved.