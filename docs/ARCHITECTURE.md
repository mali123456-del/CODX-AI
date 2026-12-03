# CODX AI — Architecture

## Product structure
CODX AI is a web-first AI development workspace. Its current runtime is React 19 + TypeScript + Vite 6 on the client and Express 4 + TypeScript on the API. The repository is split into npm workspaces:

- `apps/web`: authenticated Command Center, Chat & Agent Workspace, Projects and Models & Providers.
- `apps/api`: REST API under `/api/v1`, SSE conversation streaming, auth, scoped API tokens, task approvals and OpenAPI.
- `packages/shared`: Zod contracts, domain errors, encryption, path guards and SSRF controls.
- `packages/db`: tenant-scoped SQLite and PostgreSQL stores with Drizzle migrations.
- `packages/providers`: normalized provider adapter interface, model discovery, streaming and usage normalization.
- `packages/agent`: planning, tool registry, approval lifecycle, execution and checkpoints.
- `packages/codebase`: repository scanning, search and AST intelligence.
- `packages/knowledge`: ingestion, chunking, retrieval, citations and hardened crawler.

## Provider request path
The API resolves the tenant's configured provider, decrypts the stored credential server-side, checks that the requested model is registered/available/enabled, then calls the normalized adapter. Provider keys are never returned to the browser in plaintext.

Supported native adapters: Gemini, Anthropic and OpenAI. The OpenAI-compatible adapter supports gateways such as FreeLLMAPI when configured with a base URL and a compatible API key. Custom provider base URLs are validated and dispatched through `createPinnedProviderTransport`: DNS answers are checked, connection-time lookup uses the validated address map, metadata/link-local targets are blocked, and redirects/cross-origin pivots are refused.

Ollama and local GGUF identifiers exist in shared schemas, but do not imply working inference adapters. Do not display them as ready until runtime integration is implemented and tested.

## Data and trust boundaries
- All user-owned records are tenant-scoped in store operations.
- Uploaded files, crawler pages and retrieved knowledge are untrusted input, never system instructions.
- API credentials are encrypted at rest and masked in responses.
- Model availability/capabilities must come from live discovery or explicit verified fixtures; candidate labels are not proof of support.
- File/terminal agent actions remain subject to scoped permissions and approval gates.

## Frontend design
The UI uses React Router, TanStack Query, Zustand and Lucide React with custom CSS tokens. The original CODX code-path mark is in `apps/web/public/logo-icon.svg`. Current navigation covers Home, Workspace, Projects and Models & Providers. Avoid dead navigation links: add a route and a working backend contract before exposing a new panel.

## Desktop status
A native Tauri 2 companion is not part of the verified web build. Rust/Cargo/MSVC setup and a real desktop packaging journey remain separate blocked work; do not claim desktop parity yet.
