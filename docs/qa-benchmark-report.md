# Persisto QA and benchmark report

Run date: 2026-12-05  
Runtime: Node.js v22.16.0 on the local development environment

## Results

These values are test observations from this checkout, not production capacity claims. Client-side persistence and recovery measurements use `fake-indexeddb`; synchronization uses the client outbox with a controlled 30 ms delay per mocked HTTP request. API measurements use the real Express app and local MongoDB over loopback.

| Measurement | Sample | Result | Method |
| --- | --- | ---: | --- |
| State normalize/serialize/restore | 11 runs; 2 tabs, 16 widgets, 6,935 serialized bytes | 0.520 ms median | Node `performance.now()` around normalize, serialize, and reconstruct |
| State capture pipeline | 1 run, including scheduled local persistence | 18.374 ms | `StateCaptureService.schedule()` through `flush()` |
| Local capture persistence | 7 runs | 5.305 ms median | Dexie capture plus outbox write against `fake-indexeddb` |
| Workspace operation persistence | 7 runs | 3.658 ms median | Dexie workspace plus outbox write against `fake-indexeddb` |
| Synchronization | 2 queued operations; 30 ms delay per mocked request | 136.049 ms total | `syncOutbox()` through acknowledgements; includes scheduling and local work |
| Recovery after database reopen | 1 valid local snapshot | 2.166 ms | Reopen IndexedDB, read workspace/outbox and validate the recovery timeline |
| API operation commit | 1 request | 26.489 ms | Authenticated HTTP operation through Express and local MongoDB |
| Cross-session recovery retrieval | 1 request | 20.294 ms | Recovery endpoint fetched under a second login session for the same account |
| Previous-version restore | 1 request | 18.695 ms | Authenticated restore operation through Express and local MongoDB |

State restoration accuracy passed for workflow status, active tab, widget settings, note text, unfinished task values, filters, selected widget IDs, search query, scroll position, and sidebar state. The interruption simulation reopened the local database and recovered the workspace plus its unsynchronized operation successfully. These isolated benchmark and HTTP end-to-end runs were performed after the full suite to reduce test contention.

## Automated coverage

- Client `node:test`: state capture and serialization, IndexedDB/outbox durability, conflict resolution, prior-version restore preservation, schema validation, recovery after database close/reopen, and simulated delayed/disconnected synchronization.
- Server `node:test`: registration/login/refresh/logout, authenticated API access and ownership, workspace CRUD, operation idempotency, Socket.IO updates, stale/concurrent edits, conflict responses, recovery snapshots, and restoration from a second authenticated session.
- End-to-end HTTP workflow: register, create and activate workspace, save a note and unfinished task, retry an operation, recover on a second session, restore a previous version, and verify authorization.

## Environment limits

Playwright, Vitest, Supertest, and a Chrome/Edge/Chromium executable are not installed in this workspace. The main workflow was exercised end to end through the real HTTP application and MongoDB, while browser-reload/crash behavior was simulated by closing and reopening IndexedDB. No real browser rendering, browser crash, or physical multi-device network latency was measured. The slow-network result is explicitly a controlled mock, and all timings are local development measurements.
