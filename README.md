# CODX-AI

**CODX AI — Code Beyond Limits**

An AI coding workspace built with TypeScript, React, Express, PostgreSQL/SQLite, and Tree-sitter/ripgrep codebase intelligence. A native desktop client is planned and has not yet been implemented.

## Status

> Verification (2026-12-03, current phase): all 8 workspace production builds and TypeScript compilation pass; npm test passes 95/95 tests; Playwright passes 1 browser journey; ESLint has 0 errors (13 explicit-any warnings); npm audit --omit=dev reports 0 vulnerabilities. The expanded provider suite includes mocked discovery contracts for Groq, OpenRouter, DeepSeek, Mistral, xAI, Together AI, Fireworks AI and Cerebras. The web app includes PWA assets and an offline fallback; API/authenticated data are never cached. Full native Windows/Tauri packaging remains blocked because Rust/Cargo/MSVC are unavailable; PWA is not a native desktop app. Live provider credentials and provider-specific feature parity remain unverified. See [implementation status](docs/IMPLEMENTATION-STATUS.md).

## Product status and roadmap

The browser application includes login/register, a data-backed Command Center, conversation workspace, searchable and renameable conversations, projects, provider/model settings, and small plain-text attachments (TXT, Markdown, CSV, JSON) plus PDF/DOCX/XLSX document extraction (PPTX partial). Chat response streaming is tested against a deterministic local adapter; provider-backed generation has not been tested with live credentials. Agent approval, execution and rollback have disposable-project integration coverage. Crawler URL/redirect/robots checks have deterministic tests, and connection-level DNS rebinding protection is verified at the socket level. See [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md) for evidence-based status and blockers.

## Architecture Overview

- `packages/shared` — Shared Zod schemas, domain types, AES-256-GCM encryption, path-traversal guards, SSRF validator, secret scanner
- `packages/db` — Multi-tenant database schema (PostgreSQL Drizzle ORM + migrations, and explicit local `node:sqlite` adapter)
- `packages/providers` — Common AI provider interface, capability registry, native Gemini / Anthropic / OpenAI adapters, named OpenAI-compatible presets (Groq, OpenRouter, DeepSeek, Mistral, xAI, Together AI, Fireworks AI, Cerebras) and custom gateways; BYOK, usage & budget enforcement
- `packages/codebase` — Repository scanner, secret exclusions, ripgrep/regex search, Tree-sitter WASM + AST symbol indexer, dependency graph, context retrieval
- `packages/agent` — Autonomous task state machine, structured planner, typed tool registry, file editing + unified diffs + checkpoints, Ask/Plan/Agent/Debug modes, multi-agent coordinator, skills, deterministic lifecycle hooks
- `packages/knowledge` — Document ingestion, chunking, hybrid retrieval with citations, dataset governance, SSRF-hardened web crawler, GGUF binary inspector
- `apps/api` — Express `/api/v1` REST + SSE streaming server, auth, scoped tokens, rate limiting, audit logs, OpenAPI spec
- `apps/web` — React + TypeScript + Vite unified workspace UI (Chat & Agent Workspace, Projects, Models & Settings) with installable PWA shell and conservative offline fallback
- Windows desktop — planned; no desktop source directory or Tauri manifest is present in this checkout.

## Quick Start

1. Copy `.env.example` to `.env` and set a local `APP_ENCRYPTION_KEY` (never use the sample value in production). Provider keys are optional and can incur charges if used.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run unit and API integration tests:
   ```bash
   npm test
   npm run test:integration
   npm run test:security
   ```
4. Start the full local development workflow (builds once, then watches packages, API and web):
   ```bash
   npm run dev
   ```

You can also run the API alone with `npm run dev:api` or web server with `npm run dev:web`. Run the Chromium journey with `npm run test:e2e`; this first builds workspaces and uses an isolated in-memory database with a mock provider. This host's Node `os.userInfo()` fails with `uv_os_get_passwd ENOMEM`; API development avoids `tsx` and runs the compiled server under a TypeScript watch compiler. Details and exact verification are in `docs/IMPLEMENTATION-STATUS.md`.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Implementation status, verification and blockers](docs/IMPLEMENTATION-STATUS.md)
- [Competitor-informed product gap analysis](docs/research/COMPETITOR-GAP-ANALYSIS.md)
- [Competitor and provider research update (2026-12-03)](docs/research/COMPETITOR-RESEARCH-UPDATE-2026-12-03.md)
- [Feature inventory](feature-inventory.md)
