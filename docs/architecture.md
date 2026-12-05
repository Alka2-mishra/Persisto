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

## Real-time workspace synchronization

The Express HTTP server hosts Socket.IO at `/socket.io`; Vite proxies that path to the API during development. The browser authenticates a socket with the same HttpOnly `persisto_access` cookie used by the API and sends a generated device ID plus a per-tab session ID. The server verifies the JWT at connection time. Each `workspace:join` and every subsequent sync or update checks that the authenticated user owns the workspace. Room names are server-generated as `workspace:<id>` and are never accepted directly from the client.

Clients join with `workspace:join`, request a current snapshot with `workspace:sync`, and leave with `workspace:leave`. Durable outbox records are sent as `workspace:update` and acknowledged through both the Socket.IO callback and `workspace:sync:ack`. The server validates the operation shape and dashboard fields, checks the base version, then atomically writes the update and its operation ID to MongoDB. Only after that write succeeds does it emit `workspace:updated` to other devices in the room. Operation IDs in the bounded server ledger make retries idempotent; a repeated accepted operation returns its original acknowledgement without another broadcast. Existing HTTP outbox synchronization remains the fallback when no live socket is available.

On connection and reconnection, clients rejoin and request a fresh snapshot. Incoming server snapshots and accepted updates reconcile into IndexedDB; already-pending workspace edits are retained and marked as conflicts, while safe pending capture writes are rebased. The originating device ignores its own broadcast, preventing event-to-outbox loops. `device:connected` and `device:disconnected` events carry device and tab-session identifiers for workspace presence.

To demo, sign in to the same account in two separate browser profiles, open the same workspace, and wait for the `Live` indicator. Use the pencil beside a widget title on Device A, change the revenue chart title, and press Enter or move focus away. Device B receives the committed title through `workspace:updated` without refreshing. The automated coverage is in `server/src/tests/realtime.test.js`.

## Conflict detection and resolution

Each durable workspace operation includes its `baseVersion` and a `baseWorkspace` snapshot representing that version. The server validates the base version and keeps a versioned operation history with operation ID, device ID, operation type, changed paths, and resolution marker. The history and idempotency ledger are each bounded to the newest 2,000 entries. `GET /api/workspaces/:workspaceId/history` returns the owner-scoped audit history. Direct workspace edits and state captures also add history entries so version gaps are explicit.

For a stale workspace edit, the server compares the operation's base snapshot, the current committed workspace, and the device's proposed workspace. It maps tabs and widgets by stable IDs and recursively compares object fields. Disjoint edits merge automatically: for example, a title change on one widget and a filter change on another can both be accepted. If both sides changed the same scalar field, deleted versus edited the same item, or reordered the same keyed collection differently, the server returns a conflict with paths, both candidate versions, and intervening history. It does not commit either overlapping value. A missing or truncated history interval also requires a deliberate resolution instead of guessing.

Capture-only operations are rebased onto the latest canonical workspace before saving their device UI snapshot. They cannot replace newer dashboard fields. Since the capture UI snapshot is one workspace-level record, the most recently accepted capture supplies its UI fields; each device's durable IndexedDB snapshots remain local.

The dashboard retains the conflicted outbox operation and offers the local device version, the latest server version, or a manual JSON result. Saving a choice records the old operation locally as resolved and queues a new operation against the latest server version; the server audit trail records that resolution. Pending originals are never silently removed. A rejected or offline resolution remains in the durable local database for retry or correction.

The merge is structural, not semantic. It cannot safely combine edits to the same note text or the same checklist item, infer that two new widgets represent the same intent, or merge arbitrary non-ID arrays. These cases stay visible as conflicts. Operation history is retained for a bounded number of versions, so clients older than that window must make a manual choice using the current server and local snapshots. The manual editor accepts workspace JSON and the server still validates every saved field.

## Workspace recovery

On startup, the authenticated account's last active workspace is fetched from server metadata; a per-account IndexedDB preference is the offline fallback. Activating a workspace updates that preference only after an owner-scoped server check. `GET /api/workspaces/:workspaceId/recovery` verifies ownership and returns the current workspace plus up to 50 persisted version snapshots. Accepted workspace operations, captures, direct edits, and initial workspace creation write server snapshots. Deleting a workspace also deletes its cloud snapshots.

The recovery screen combines those cloud versions with up to 30 local IndexedDB capture snapshots and the device's pending, sending, or conflicted outbox operations. Unsupported or malformed state schemas are skipped. Reconstruction restores workspace tabs and workflow stage, widget configuration and filters, captured UI search and sidebar state, scroll position, notes, and unfinished tasks. The timeline compares the selected version against the latest state by field path. Restoring an older version creates a new durable workspace operation, preserving any earlier unsynchronized operations; it does not rewrite history.

Cloud recovery is available on another authenticated device for committed server versions. An unacknowledged operation remains only on the device whose IndexedDB holds it; it cannot be fetched by another device until synchronization succeeds. Local recovery depends on browser storage surviving and being available to the same browser profile. If local storage is cleared, only committed cloud snapshots remain. Cloud and local histories are bounded (50 and 30 snapshots respectively), and snapshots with unknown schema versions are not restored. A restore queued while offline is permission-checked by the server when it later synchronizes; an online restore rechecks ownership before it is queued.
