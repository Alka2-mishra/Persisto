# Persisto — Your Workspace, Without Interruption

> **A cross-device workspace continuity platform designed to help people resume their digital work after browser crashes, network interruptions, or switching devices.**

Persisto aims to preserve the context of a user's workspace so an interruption does not mean starting over. The project is being developed incrementally: first establishing a maintainable full-stack foundation and a State Capture Engine, then extending it toward offline persistence, synchronization, and recovery.

<p align="center">
  <strong>Capture your workspace · Preserve your context · Continue anywhere</strong>
</p>

---

## Table of Contents

- [The Problem](#the-problem)
- [Our Approach](#our-approach)
- [Project Status](#project-status)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [State Capture Engine](#state-capture-engine)
- [Data Flow](#data-flow)
- [Repository Structure](#repository-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [API Health Check](#api-health-check)
- [Testing](#testing)
- [Engineering and Security](#engineering-and-security)
- [Technical Decisions](#technical-decisions)
- [Challenges and Edge Cases](#challenges-and-edge-cases)
- [Roadmap](#roadmap)
- [Technical Interview Guide](#technical-interview-guide)
- [Contributing](#contributing)

---

## The Problem

Modern work is spread across browser tabs, tools, and devices. A browser crash, accidental closure, device switch, or unstable internet connection can interrupt that work and force users to reconstruct their previous context manually.

Persisto is designed to reduce that friction by making a workspace something that can be captured, stored, and eventually resumed across sessions and devices.

## Our Approach

Persisto is being built around a few engineering principles:

- **Capture workspace context:** represent the current workspace as structured application data.
- **Separate concerns:** keep UI state, capture logic, API routes, business logic, and persistence responsibilities distinct.
- **Design for interruptions:** build toward local persistence and recovery rather than assuming a connection is always available.
- **Enable continuity across devices:** introduce real-time and synchronization capabilities in a later phase.
- **Build incrementally:** test each foundation before adding more complex distributed-state behavior.

## Project Status

Persisto is an incremental project. The table below intentionally separates the current foundation from the product roadmap.

| Capability | Status |
|---|---|
| React + Vite frontend foundation | Implemented |
| Node.js + Express backend foundation | Implemented |
| Backend health-check API | Implemented |
| Workspace CRUD integration | Implemented |
| State Capture Engine | Implemented |
| State Capture Engine tests | Implemented |
| MongoDB persistence | Verify current configuration and runtime integration |
| JWT authentication | Planned / verify before marking complete |
| IndexedDB offline persistence with Dexie.js | Planned |
| Socket.IO real-time communication | Planned |
| Cross-device synchronization | Planned |
| Browser-crash and session recovery | Planned |

> Keep this table aligned with the code. Move a feature to “Implemented” only after its behavior is present and tested.

## Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React.js, Vite | Component-based interface and development server |
| Styling | Tailwind CSS | Consistent utility-first styling |
| Backend | Node.js, Express.js | HTTP API and server-side application logic |
| Database | MongoDB | Persistent document storage |
| Real-time communication | Socket.IO | Planned communication between connected clients |
| State management | Zustand | Centralized client-side state |
| Offline storage | IndexedDB, Dexie.js | Planned browser-local persistence |
| Authentication | JWT | Planned token-based authentication |

---

## Architecture

The diagram shows the intended system boundaries. Dashed connections represent capabilities planned for later phases, not necessarily active runtime flows.

```mermaid
flowchart TB
    USER[User] --> UI[React + Vite Frontend]

    UI --> STORE[Zustand Store]
    UI --> API[Express REST API]

    API --> VALIDATE[Request Validation]
    VALIDATE --> SERVICE[Application Services]
    SERVICE --> DB[(MongoDB)]

    UI -. future local persistence .-> IDB[(IndexedDB / Dexie.js)]
    UI -. future real-time events .-> SOCKET[Socket.IO]
    SOCKET -. future server events .-> API

    JWT[JWT Authentication - planned] -.-> API
```

### Layer Responsibilities

**Frontend — React + Vite**

- Renders the workspace interface.
- Handles user interactions.
- Communicates with backend endpoints through an API layer.
- Uses Zustand for shared client-side state.

**State management — Zustand**

- Keeps shared UI/application state in one predictable place.
- Allows components to read and update state without passing props through every level.
- Can provide a clean integration point for workspace capture and restoration flows.

**Backend — Node.js + Express**

- Exposes HTTP endpoints.
- Validates incoming request data.
- Delegates application behavior to service modules.
- Returns consistent responses and handles errors.

**Database — MongoDB**

- Intended to store persistent workspace-related records.
- A document database can represent evolving workspace structures without requiring every nested field to be modeled as a relational table.

**Future offline and real-time layers**

- Dexie.js will provide a convenient API over browser IndexedDB for local persistence.
- Socket.IO will support live communication between connected clients.
- These layers will need conflict handling and synchronization rules before they can safely coordinate multiple devices.

---

## State Capture Engine

The State Capture Engine is an early core component of Persisto. Its responsibility is to take the current workspace state and produce a structured representation that the rest of the application can process.

### Why it matters

Without a consistent representation of workspace state, saving and restoring a workspace becomes difficult. A dedicated capture layer creates a boundary between **what the workspace currently contains** and **where that information is stored**.

This separation makes the capture behavior easier to test and lets the persistence strategy evolve independently.

### Conceptual flow

```mermaid
flowchart TD
    A[Current workspace state] --> B[State Capture Engine]
    B --> C[Collect relevant state]
    C --> D[Structure captured data]
    D --> E[Workspace application flow]
    E --> F[Backend API]
    F --> G[(Persistent storage)]
```

This diagram describes the intended responsibility flow. Refer to the source code for the exact capture fields, function names, validation rules, and persistence sequence.

### Beginner-friendly explanation

Think of the State Capture Engine as taking a structured snapshot of a workspace.

1. The application has a current workspace state.
2. The capture logic reads the relevant information.
3. It organizes that information into a predictable data structure.
4. The application can then pass that structure to the workspace API or a persistence layer.
5. Tests check that the capture behavior works for expected and unusual inputs.

The capture engine should not need to know whether the data will ultimately be stored in MongoDB, IndexedDB, or another persistence system. Keeping those responsibilities separate reduces coupling.

### Database interaction

At a high level, the backend persistence flow is:

1. The frontend sends workspace data to an API endpoint.
2. The backend validates the request.
3. A route/controller passes the valid data to the relevant application or service layer.
4. The persistence layer creates or updates a workspace record.
5. The API returns a success or error response.

The exact collection names, schema fields, indexes, and CRUD function names depend on the current backend implementation. They should be documented from the actual model and service files rather than guessed.

---

## Data Flow

### Current foundation: request/response flow

```mermaid
sequenceDiagram
    actor User
    participant UI as React UI
    participant Store as Zustand
    participant API as Express API
    participant DB as MongoDB

    User->>UI: Interacts with workspace
    UI->>Store: Updates application state
    UI->>API: Sends workspace request
    API->>API: Validates request
    API->>DB: Performs persistence operation
    DB-->>API: Returns operation result
    API-->>UI: Sends HTTP response
    UI-->>User: Displays updated state
```

This is a high-level request/response model. The exact sequence for each operation should be confirmed against the current implementation.

### Future direction: offline and cross-device continuity

```mermaid
flowchart LR
    A[Workspace changes] --> B[Local state]
    B -. planned .-> C[IndexedDB via Dexie]
    B --> D[Backend API]
    D --> E[(MongoDB)]
    E -. planned synchronization .-> F[Socket.IO events]
    F -. planned .-> G[Other connected device]
    C -. planned recovery .-> H[Resume workspace]
```

A reliable multi-device design will also need versioning, conflict resolution, reconnection handling, and a clear source-of-truth strategy.

---

## Repository Structure

The exact directory names may vary in the current repository. This is a suggested production-oriented structure for the project as it grows:

```text
Persisto/
├── client/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── store/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   └── package.json
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── utils/
│   │   └── app.js
│   ├── tests/
│   ├── .env.example
│   └── package.json
│
├── docs/
│   └── architecture.md
├── .gitignore
└── README.md
```

> This is a target layout, not a claim that every directory already exists. Preserve the actual project structure when following the setup instructions.

---

## Getting Started

### Prerequisites

- Node.js (prefer a supported LTS release)
- npm
- Git
- MongoDB, if required by the current backend configuration

### 1. Clone the repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd Persisto
```

### 2. Install dependencies

Run installation in the directories that contain the frontend and backend `package.json` files.

```bash
cd client
npm install

cd ../server
npm install
```

If your project uses different directory names, substitute the actual paths.

### 3. Configure environment variables

Create local `.env` files from the relevant `.env.example` files. Example values are shown below; only keep variables that the current code actually reads.

**Frontend example**

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

**Backend example**

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/persisto
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_URL=http://localhost:5173
```

Never commit real secrets or production credentials. Vite exposes variables prefixed with `VITE_` to browser code, so never put private keys or server secrets in frontend environment variables.

### 4. Start the backend

```bash
cd server
npm run dev
```

### 5. Start the frontend

Open a second terminal:

```bash
cd client
npm run dev
```

The Vite development server commonly uses `http://localhost:5173`. The backend host and port depend on your environment configuration.

> These commands assume the directories and scripts shown above. Check the actual `package.json` files if a command is unavailable.

---

## Environment Variables

| Variable | Where | Description |
|---|---|---|
| `VITE_API_BASE_URL` | Frontend | Base URL used by the frontend to call the API |
| `PORT` | Backend | Port used by the Express server |
| `NODE_ENV` | Backend | Runtime environment |
| `MONGODB_URI` | Backend | MongoDB connection string |
| `JWT_SECRET` | Backend | Secret used for signing/verifying JWTs, if JWT is implemented |
| `CLIENT_URL` | Backend | Allowed frontend origin for CORS configuration |

Use `.env.example` for documented placeholders and `.env` for local secrets. Do not add credentials to screenshots, logs, commits, or issue descriptions.

---

## API Health Check

The backend foundation includes a health-check endpoint intended to confirm that the API process is responding.

```http
GET /api/health
```

Check the route implementation for the exact response shape and route prefix.

A successful health-check response confirms that the API can respond. It does not automatically prove that MongoDB or every external dependency is healthy. A deeper readiness check can be added later if needed.

---

## Testing

Run the test scripts that are actually defined in the relevant `package.json` files.

For example:

```bash
# Backend
cd server
npm test
```

```bash
# Frontend
cd client
npm test
```

The State Capture Engine has tests in the current project history. As the feature evolves, useful test cases include:

- A normal workspace with populated state.
- An empty workspace.
- Missing or malformed fields.
- Repeated capture of unchanged state.
- Unexpected values and unsupported data.
- API or database failures during persistence.
- Large workspace payloads.
- Changes that happen while a capture is being prepared.

Do not report a test suite as passing unless it has been run against the current commit.

---

## Engineering and Security

Persisto is being developed with the following practices:

- **Environment-based configuration:** keep credentials outside source code.
- **Input validation:** validate request bodies, route parameters, and query parameters at the API boundary.
- **Centralized error handling:** return useful client errors without exposing internal stack traces.
- **Separation of concerns:** keep routes, controllers, services, and database models focused on their own responsibilities.
- **Authentication and authorization:** protect private workspace data before exposing it to users.
- **Restricted CORS:** allow only trusted frontend origins in production.
- **Safe logging:** never log passwords, tokens, or sensitive workspace content.
- **Automated tests:** protect important behavior and edge cases.
- **Git hygiene:** exclude `.env`, dependency folders, build output, logs, and local-only files.

---

## Technical Decisions

### Why React?

React's component model makes it practical to split a workspace interface into reusable pieces. It also has a mature ecosystem for routing, state management, and testing.

### Why Express?

Express provides a lightweight way to define API routes and middleware. It keeps the backend flexible while allowing the application to grow into separate controller and service layers.

### Why MongoDB?

Workspace data can contain nested and evolving structures. MongoDB's document model is a reasonable fit for this kind of data, provided schemas and validation are designed carefully.

### Why Zustand?

Zustand offers shared state with relatively little boilerplate. It can keep workspace state accessible to multiple components without introducing a large state-management framework.

### Why IndexedDB and Dexie.js?

Browser storage is important for an application that aims to tolerate connectivity interruptions. IndexedDB provides persistent browser-side storage, while Dexie.js offers a more approachable API for working with it. This is a planned layer until it is implemented and tested in the application.

### Why Socket.IO?

Cross-device continuity may require updates to reach other connected clients. Socket.IO provides event-based, bidirectional communication and reconnection support. It does not, by itself, solve data conflicts or guarantee durable synchronization; those rules must be designed by the application.

### Why build incrementally?

Capturing state, storing it, synchronizing it, and recovering it are separate engineering problems. Building and testing the foundation first reduces complexity and makes failures easier to isolate.

---

## Challenges and Edge Cases

A continuity platform must account for more than the happy path.

| Scenario | Why it matters | Design consideration |
|---|---|---|
| Browser closes during a save | A request may not finish | Add durable local writes and recovery checkpoints |
| Internet disconnects | Server cannot be reached | Queue local changes for later synchronization |
| Two devices edit the same workspace | Updates can conflict | Add versioning and an explicit conflict policy |
| Duplicate events or retries | The same update may arrive more than once | Make operations idempotent where appropriate |
| Stale client reconnects | It may hold an older state | Compare versions before applying updates |
| Invalid workspace payload | Bad data can corrupt state | Validate at API and persistence boundaries |
| Large workspace snapshots | Memory and request limits matter | Define payload limits and consider incremental updates |
| Authentication expires | A client may no longer be authorized | Handle token expiry and re-authentication safely |

These are design concerns and roadmap items; they should not be presented as solved until the corresponding behavior exists in code and tests.

---

## Roadmap

- [x] Establish the frontend and backend foundation.
- [x] Add a backend health-check endpoint.
- [x] Build the initial workspace CRUD integration.
- [x] Implement the initial State Capture Engine.
- [x] Add tests for the State Capture Engine.
- [ ] Verify and complete persistent workspace storage.
- [ ] Add secure authentication and authorization.
- [ ] Add IndexedDB persistence through Dexie.js.
- [ ] Add offline change tracking and a retry queue.
- [ ] Add Socket.IO event communication.
- [ ] Define versioning and conflict-resolution behavior.
- [ ] Implement cross-device synchronization.
- [ ] Implement crash/session recovery and restoration.
- [ ] Add end-to-end tests and production deployment configuration.

---

## Technical Interview Guide

Use these answers as a starting point. Adjust them to match the exact code you personally implemented.

### 1. What is Persisto?

**Sample answer:**

"Persisto is a workspace continuity platform. The problem I am addressing is that people can lose their working context when a browser crashes, the network disconnects, or they switch devices. I am building it incrementally, starting with a full-stack foundation and a State Capture Engine, with offline persistence, synchronization, and recovery as later phases."

### 2. What does the State Capture Engine do?

**Sample answer:**

"It takes the current workspace state and converts the relevant information into a structured representation. I separated this logic from the UI and persistence layers so it can be tested independently and reused regardless of whether the state is eventually stored locally or on the server."

### 3. Why did you choose the MERN stack?

**Sample answer:**

"I chose React for reusable UI components, Express and Node.js for the API, and MongoDB for flexible document storage. JavaScript across the frontend and backend also makes it easier to share concepts and move between application layers."

### 4. Why Zustand instead of Context API?

**Sample answer:**

"Context works well for values that do not change frequently, but a workspace can have state used by many components. Zustand provides a simple centralized store with less boilerplate and lets components subscribe to the state they need."

### 5. How would you support offline work?

**Sample answer:**

"I plan to use IndexedDB through Dexie.js to persist workspace changes locally. When connectivity returns, the client can send pending changes to the backend. I would also need versioning and conflict-resolution rules so an older local state does not overwrite a newer update."

### 6. Does Socket.IO solve synchronization conflicts?

**Sample answer:**

"No. Socket.IO provides real-time event transport, but it does not decide which update is correct when two devices edit the same workspace. I would handle that at the application level using versions, timestamps where appropriate, and a defined conflict-resolution strategy."

### 7. How do you test the capture logic?

**Sample answer:**

"I test the capture behavior independently with representative workspace states and edge cases. I want to verify that normal, empty, and invalid inputs behave predictably. Keeping capture logic separate from the UI makes these tests easier to write and maintain."

### 8. What was an important architectural decision?

**Sample answer:**

"One important decision was separating state capture from persistence. The capture layer is responsible for producing a structured representation; the persistence layer is responsible for storing it. This reduces coupling and makes it easier to introduce local storage or server-side persistence without rewriting the capture logic."

### 9. What would you improve before production?

**Sample answer:**

"I would complete authentication and authorization, add robust offline persistence, define synchronization and conflict-resolution rules, and increase integration and end-to-end test coverage. I would also add observability, request limits, and production security configuration."

### Interview tip

Be precise about what is implemented today. Explain one real function or test from your code, the input it receives, the output it produces, and one edge case you handled. A clear explanation of a working feature is stronger than claiming a complete distributed system that is still on the roadmap.

---

## Contributing

Contributions and suggestions are welcome.

1. Fork the repository.
2. Create a feature branch.
3. Make a focused change.
4. Run the relevant tests.
5. Open a pull request with a clear description of the change.

## Project Vision

Persisto is an ongoing engineering project focused on a practical problem: **your work should not disappear just because your session does.**

The goal is to make workspace continuity dependable through thoughtful state capture, local persistence, synchronization, and recovery—built and tested one layer at a time.
