# Persisto Architecture

The client is a React application served by Vite. During development, Vite proxies `/api` requests to the Express server, so the browser uses a same-origin API path. `VITE_API_URL` can be set for deployments where a direct API origin is required; the server must allow that exact origin in `CORS_ORIGINS`.

The Express application is separated into route, middleware, and configuration modules. Mongoose connects when `MONGODB_URI` is supplied. Database connection failures are logged without preventing the API's health endpoint from starting.

## Workspace state capture

The client captures explicit application state through `client/src/services/stateCapture.js`. The shared, JSON-safe schema lives in `shared/workspaceState.js`; it is independent of React component state and does not include credentials or browser-private data. Capture requests are debounced, compared by a canonical content fingerprint, and skipped when the reconstructable content has not changed. A new capture receives a UUID state identifier and ISO 8601 capture timestamp. The service tracks pending writes as dirty and clears that flag after persistence succeeds.

Schema version 1 fields:

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Integer schema version used to select a compatible reader or migration. |
| `stateId` | Unique identifier for this captured state. |
| `capturedAt` | UTC ISO 8601 time when the snapshot was normalized. |
| `workspace.id` | Active workspace identifier. |
| `workspace.name` | Workspace display name. |
| `workspace.status` | Workflow stage (`active`, `paused`, or `syncing`). |
| `workspace.activeTabId` | Tab to restore as active. |
| `workspace.tabOrder` | Ordered tab identifiers. |
| `workspace.tabsById` | Normalized tab records with display names and ordered widget references. |
| `workspace.widgetsById` | Normalized widget records keyed by tab and widget ID; retains position, size, settings, and filters. Widget settings include unsaved note text and incomplete checklist items. |
| `ui.activeWorkspaceId` | Workspace selected in the application. |
| `ui.selectedWidgetIds` | Widget identifiers selected for the active view; currently the visible widgets on the active tab. |
| `ui.searchQuery` | Current workspace search text. |
| `ui.scrollPositions` | Named numeric scroll offsets, currently the main window offset. |
| `ui.sidebarOpen` | Whether the workspace sidebar is expanded. |

Serialization is canonical JSON with recursively sorted object keys. Deserialization validates the version and required normalized collections before reconstruction. Unknown versions fail explicitly so a later version can add a migration without silently misreading data. The latest state is stored in the workspace's `captureState` field. `PUT /api/workspaces/:workspaceId/state` validates the envelope and uses an owner-scoped atomic field update; workspace list responses omit this larger field. Workspace reads remain authenticated and ownership-scoped.

The capture schema intentionally excludes passwords, access or refresh tokens, arbitrary browser storage, cookies, browsing history, and unrelated device state. Only values needed to reconstruct Persisto's workspace view are captured.

## Offline persistence and synchronization

The client uses Dexie over IndexedDB (`persisto-offline`) and requests persistent browser storage where supported. The `workspaces` table stores each owner's latest locally reconstructable workspace, capture state, server version, and synchronization status. The `snapshots` table retains recent versioned captures (up to 30 per workspace, sampled at five-second intervals). The `outbox` table stores durable operations, and `meta` stores a generated device identifier plus a minimal user profile for reopening the app offline. No access or refresh tokens are written to IndexedDB or localStorage.

Outbox records contain `operationId` (stable UUID used for idempotency), `workspaceId`, `deviceId`, `baseVersion` (the last server version known when queued, rebased to the acknowledged version during ordered sync), `operationType` (`workspace.update` or `capture.update`), `payload`, ISO `createdAt`, a monotonic local `sequence`, and `status` (`pending`, `sending`, or `conflict`). Local workspace writes and outbox insertion share an IndexedDB transaction. Pending unsent updates of the same kind may be coalesced while retaining their operation ID; an operation already being sent is never changed.

Synchronization runs when the browser comes online, after new local edits, and on a retry interval. Operations are sent in creation order per workspace. The server checks ownership, base version, and an applied-operation ledger atomically. The client removes an operation only after an explicit acknowledgement; failed requests return to `pending`, while version conflicts remain durable as `conflict` and block later operations for that workspace. On startup, interrupted `sending` operations return to `pending` and can be retried safely. Quota failures prune old snapshots and retry the transaction; if IndexedDB still cannot accept a write, the error is surfaced and the outbox transaction does not partially commit.
