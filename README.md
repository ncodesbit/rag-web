# rag-web

A typed Next.js frontend for [rag-service](https://github.com/ncodesbit/rag-service): manage document collections, watch ingestion, ask questions with streamed, cited answers, and compare keyword, vector and hybrid retrieval side by side.

[![CI](https://github.com/ncodesbit/rag-web/actions/workflows/ci.yml/badge.svg)](https://github.com/ncodesbit/rag-web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Ask tab: a streamed answer with inline citation markers; the selected citation's passage is highlighted in the sources panel](docs/screenshots/ask.png)

![Search tab: keyword, vector and hybrid results in three columns, each hit showing its rank in the other modes](docs/screenshots/search.png)

<sub>Screenshots are captured by Playwright against the bundled mock rag-service (`pnpm screenshots`). The answer text, scores and timings come from the mock, not a language model.</sub>

## What it does

rag-web is the UI half of a retrieval-augmented generation (RAG) system. It pairs with [`ncodesbit/rag-service`](https://github.com/ncodesbit/rag-service), which does parsing, chunking, embedding, retrieval and generation, and talks to it only through that service's documented HTTP API (v1).

- **Collections**: list with document and chunk counts, create with validation, delete with confirmation.
- **Documents**: drag-and-drop or file picker, several files at once, client-side type and size checks, per-file upload progress (up to three uploads in flight), live ingestion status from pending through processing to ready or failed (with the error on hover or focus), and duplicate uploads (HTTP 409) linked to the existing row.
- **Ask**: the answer streams in as it is generated, with inline `[n]` markers where citations arrive. Selecting a marker highlights the quoted passage in the sources panel. Provider, model and token usage are shown; extractive mode, refusals, truncation, cancellation and errors each get a specific notice. Stop aborts the request all the way to rag-service.
- **Search**: runs keyword, vector and hybrid retrieval in parallel and lays them out side by side, with rank, score and each hit's rank in the other two modes. Top k is adjustable.
- **Backend status**: the top bar reports whether rag-service is ready, degraded or unreachable.

The UI follows the OS light or dark preference, works on narrow screens, and is checked with axe in both themes.

## Architecture

```mermaid
flowchart LR
  subgraph browser["Browser"]
    ui["Client components<br/>TanStack Query, SSE reader"]
  end
  subgraph web["rag-web (Next.js server)"]
    rsc["Server Components<br/>first render"]
    bff["Route handlers /api/*<br/>(BFF)"]
    client["server-only rag-service client<br/>zod validation, API key, X-Request-ID"]
  end
  rs["rag-service /v1"]

  ui -- "JSON, multipart uploads" --> bff
  ui -- "POST /api/collections/:id/ask" --> bff
  rsc --> client
  bff --> client
  client -- "X-API-Key, X-Request-ID" --> rs
  rs -. "text/event-stream, passed through unbuffered" .-> bff
  bff -. "same bytes" .-> ui
```

The browser only ever calls same-origin `/api/*` routes. Those route handlers, and the Server Components that render the first view, reach rag-service through one server-only module that holds the API key.

## Quick start

Requirements: Node.js 24 or newer and pnpm 11 (`corepack enable` provides the version pinned in `package.json`).

### With rag-service

```bash
# 1. Start rag-service (see its README for provider and model settings)
git clone https://github.com/ncodesbit/rag-service
cd rag-service && docker compose up -d && cd ..

# 2. Start rag-web
git clone https://github.com/ncodesbit/rag-web
cd rag-web
corepack enable
pnpm install
cp .env.example .env.local   # point RAG_API_URL at rag-service; set RAG_API_KEY if it uses API_KEYS
pnpm dev                     # http://localhost:3000
```

### Without a backend

The repository includes an in-memory implementation of the rag-service API, used by the end-to-end tests and handy for UI work:

```bash
MOCK_SEED=1 pnpm mock                       # http://localhost:8000, with a sample collection
RAG_API_URL=http://localhost:8000 pnpm dev  # in a second terminal
```

The mock's retrieval is a toy (BM25-style keyword scoring, hashed trigram vectors, reciprocal rank fusion) and its "answers" stitch together sentences from the top sources. A question containing `refuse` ends in a refusal, `[error]` fails mid-stream, and files named `*corrupt*` or ending in `.pdf` fail ingestion. See the header of [`e2e/mock-rag-service.mts`](e2e/mock-rag-service.mts) for its options.

### Docker

```bash
docker build -t rag-web .
docker run --rm -p 3000:3000 -e RAG_API_URL=http://host.docker.internal:8000 rag-web
```

The image is a multi-stage build of the Next.js standalone output that runs as the unprivileged `node` user. Configuration is read when the server starts, so one image works for every environment.

## Configuration

All variables are read by the Next.js server at runtime and validated with zod on startup; an invalid value stops the server with a message naming the variable. There are no `NEXT_PUBLIC_` variables: the URL and key of rag-service never reach the browser.

| Variable                  | Required | Default             | Purpose                                                                                                  |
| ------------------------- | -------- | ------------------- | -------------------------------------------------------------------------------------------------------- |
| `RAG_API_URL`             | yes      |                     | Base URL of rag-service as seen from the rag-web server, e.g. `http://localhost:8000`.                   |
| `RAG_API_KEY`             | no       |                     | Sent as `X-API-Key` on every call to rag-service. Needed when rag-service has `API_KEYS` set.            |
| `RAG_API_PUBLIC_DOCS_URL` | no       |                     | Adds an "API docs" link to the top bar.                                                                  |
| `RAG_MAX_UPLOAD_BYTES`    | no       | `20971520` (20 MiB) | Upload size limit checked in the browser and the BFF. Keep it equal to rag-service's `MAX_UPLOAD_BYTES`. |
| `RAG_API_TIMEOUT_MS`      | no       | `30000`             | Timeout for ordinary calls to rag-service. Uploads allow five minutes; answer streams have no timeout.   |
| `PORT`                    | no       | `3000`              | Port of the production server.                                                                           |

## Design decisions

**A backend-for-frontend keeps the key on the server.** The API key lives only in a `server-only` module, so importing it from client code fails the build. That module never follows redirects (the key cannot be forwarded to another origin), forwards `X-Request-ID` in both directions, and turns every failure into the contract's error envelope. Failures the contract has no code for get BFF-specific ones: `upstream_unavailable` (503), `upstream_timeout` (504) and `bad_gateway` (502, also used when a response does not match the contract). Same-origin calls also mean rag-service needs no CORS configuration.

**Answer streams pass through without buffering.** The ask route returns rag-service's response body as its own, with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no` so neither response compression nor a reverse proxy holds chunks back. The incoming request's abort signal is passed upstream, so pressing Stop or closing the tab also closes the connection to rag-service, letting it stop generating; the end-to-end suite checks this against the mock's count of aborted streams. The client uses `fetch` with a streaming body reader rather than `EventSource`, which cannot send a POST body.

**An incremental SSE parser and a pure reducer.** [`src/lib/sse/parser.ts`](src/lib/sse/parser.ts) is a framework-free parser for the `text/event-stream` format. It accepts bytes split at any boundary, including a CRLF split across two chunks, and handles comments, multi-line `data`, and a leading BOM. Each event is validated against its zod schema, then applied by [`answer-reducer.ts`](src/features/ask/answer-reducer.ts), a pure state machine (`idle → streaming → done | error | cancelled`) that ignores events arriving after a terminal state. React only dispatches. The parser tests include seeded random re-chunking of complete streams.

**zod at the boundary.** [`src/lib/api/schemas.ts`](src/lib/api/schemas.ts) mirrors the API contract in one place, and TypeScript types are inferred from it. The BFF validates every rag-service response, so contract drift shows up as a logged 502 instead of `undefined` deep in the UI, and the browser client validates what the BFF returns.

**Polling for ingestion, streaming for answers.** The contract exposes ingestion only as resource state (documents and jobs over GET), and ingestion is a handful of state changes over seconds. The documents list therefore polls every 1.5 s, and only while at least one document is pending or processing; it stops once everything settles (asserted in the e2e suite). An answer is a stream of tokens where time to first token is what the user notices, so it is streamed.

**Server Components for the first view.** The collections list and the collection header are fetched on the server and passed to TanStack Query as initial data, so the first paint has content; the client takes over for mutations and polling. Updates are optimistic only where a rollback is harmless: deleting a document is, while creating a collection (names must be unique) and deleting one (which cascades) wait for the server.

## Testing

| Command            | What runs                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`        | ESLint with type-aware rules (floating promises, exhaustive switches), zero warnings allowed.                                                                                                                                                                                                                                                                                    |
| `pnpm typecheck`   | Generates Next.js route types, then `tsc --noEmit` in strict mode with `noUncheckedIndexedAccess`.                                                                                                                                                                                                                                                                               |
| `pnpm test`        | Vitest: SSE parser and stream reader, answer reducer, citation placement, quote highlighting, schemas against fixtures, formatting, env parsing, BFF client and route handlers, and component tests with Testing Library (status badge, answer and citation rendering, sources panel, upload validation and queue, `useAsk`).                                                    |
| `pnpm e2e`         | Playwright (Chromium) against the mock rag-service: create, upload, ingest, ask with streamed citations, highlight a cited passage, search in three modes; duplicate uploads; client-side rejection; Stop aborting the upstream stream; extractive mode and mid-stream errors; an unreachable backend recovering on retry; not-found pages; axe checks in light and dark themes. |
| `pnpm screenshots` | Regenerates the README screenshots.                                                                                                                                                                                                                                                                                                                                              |

`pnpm e2e` builds the app and runs the production server, not `next dev`. Streaming behaviour (compression, buffering), runtime environment handling and the standalone output only behave as they will in production there, and on-demand compilation in dev mode makes timings flaky. In CI the build step is reused. Install the browser once with `pnpm e2e:install`.

## Project layout

```
src/
  app/                 routes, layouts, error and not-found pages
    api/               BFF route handlers (collections, documents, jobs, search, ask, health)
  features/            one folder per area: collections, documents, ask, search, health
  components/          app shell and UI primitives (Radix-based dialog, tabs, tooltip)
  lib/
    api/               contract schemas, error model, browser API client
    server/            server-only: env validation, rag-service client, route helpers
    sse/               SSE parser and stream reader
e2e/                   Playwright specs, mock rag-service, fixture documents
test/                  Vitest setup and contract fixtures
scripts/               production start script for the standalone build
```

## Limitations and roadmap

- The UI has no authentication of its own. Anyone who can reach rag-web can use rag-service with the configured key, so put it behind an authenticating proxy (or add sign-in) before exposing it beyond a trusted network.
- Answers are rendered as plain text; Markdown in model output is not formatted.
- One question at a time, with no conversation history or saved answers.
- Ingestion status is polled. If rag-service adds an ingestion event stream, the documents view could subscribe to it instead.
- Upload progress measures the browser-to-rag-web leg; the BFF streams the body on to rag-service without separate progress reporting.
- The end-to-end suite runs in Chromium only.

## License

[MIT](LICENSE)
