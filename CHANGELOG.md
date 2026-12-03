# Changelog

All notable changes to CODX AI are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

All changes below are currently **unreleased** (working tree on `main`; no tags or releases exist yet).

## [Unreleased]

### Added

#### Core workspace
- Full-stack coding agent workspace: React web app (`apps/web`), Express API (`apps/api`), shared packages (`packages/*`).
- Authentication with isolated workspace tenants, session cookie + Bearer API tokens with scopes, and per-tenant authorization middleware.
- Projects: create/connect, scan & symbol index, code search, dependency graph, path-jailed file read, checkpoints with safe restore.
- Conversations: create/update, message send with SSE streaming, text/code attachments (TXT/Markdown/CSV/JSON, 10 files / 1 MB per conversation), conversation export.
- Agent task orchestration: start, approve/reject, pause, resume, cancel, retry, task trace UI, and full task report export (JSON + Markdown).
- Dashboard, models registry (enable/disable per model), usage history with daily/monthly summaries and workspace USD budgets.
- Skills, instructions (global/project/agent scope), and tenant audit logs.

#### Knowledge & RAG
- Knowledge document ingestion with chunking and citation-verified retrieval.
- Dataset import with validation, deduplication, and scanning.
- SSRF-hardened web crawler with connection-level DNS pinning (validated address is the address connected to; unpinned hosts fail closed).
- GGUF model header inspection (SHA-256, hardware, runtime).
- **Document extraction for PDF, DOCX, XLSX, TXT, Markdown, CSV, and JSON** (`packages/knowledge/src/document-extraction.ts`) with size limits (50 MB default), text-length truncation warnings, malformed-input handling, and unsupported-type plain-text fallback. PPTX is intentionally partial (listed as supported MIME type but returns a warning — no native parser).

#### Model providers
- BYOK provider configuration with encrypted credential storage and live model discovery for native OpenAI, Anthropic and Gemini adapters.
- Added named OpenAI-compatible provider presets for Groq, OpenRouter, DeepSeek, Mistral AI, xAI, Together AI, Fireworks AI and Cerebras, plus the existing configurable gateway. Adapter contracts are mocked/tested; live account credentials and full provider-specific feature parity are not claimed.
- Deterministic mock provider used by tests and E2E journeys (no real API keys required).

#### Quality gates
- 95 unit/integration-style tests (`npm test`), with 8 additional named-provider discovery contract cases. Security and browser E2E suites are tracked separately in the current implementation status.
- Connection-level DNS-pinning regression suite with socket-level evidence (`tests/security/crawler-dns-pinning.test.ts`).
- OpenAPI 3.1 specification served at `GET /api/v1/openapi.json`.

### Changed
- Added an installable PWA manifest, service worker and offline shell page. The worker excludes API routes so authentication, provider keys and user data are never cached.
- Improved keyboard/screen-reader access with a skip link, focus-contained project dialog, roving keyboard selection for agent modes and a polite streaming status announcement.
- Improved light-theme semantic colors and reduced automatic smooth-scroll motion.
- **SSRF guard** (`packages/shared/src/security/ssrf-guard.ts`): `createPinnedLookup` now defaults `options.family` to `0` ("any"), matching Node resolver behavior; brackets are stripped from hostnames before `net.isIP` checks in `resolveOutboundTarget`.
- **XLSX extraction reimplemented** on `jszip` + `cheerio` (both already in the dependency tree) with zip-bomb guards (entry-count cap, per-entry and per-document expanded-size budgets) and early truncation once `maxTextLength` is reached.
- Documentation set updated: `docs/RELEASE-READINESS.md`, `docs/FINAL-REPORT.md`, `docs/IMPLEMENTATION-STATUS.md`, `docs/TECHNICAL-DEBT.md`, `docs/MASTER-ROADMAP.md`, `docs/feature-inventory.md`, `docs/ACCESSIBILITY-REVIEW.md`.

### Fixed
- DNS-pinning tests aligned with the actual production security contract: `::1` → `SSRF_BLOCKED_HOST`, `fc00::5` → `SSRF_PRIVATE_IP`, `169.254.169.254` → `SSRF_BLOCKED_HOST`, IPv6 lookup defaults to family 0, and the cancellation test uses a pre-aborted `AbortController` for determinism.
- `resolveOutboundTarget` now handles IPv6 literal hosts wrapped in brackets.

### Security
- **Removed the `xlsx` (SheetJS) dependency** — it shipped two high-severity advisories (Prototype Pollution GHSA-4r6h-8v6p-xvw6, ReDoS GHSA-5pgg-2g8v-p4x9) with no fixed release on npm. Replacement parser uses `jszip@3.10.2` + `cheerio`, both already present. `npm audit` now reports **0 vulnerabilities** (previously 1 high, unfixable).
- Input validation retained for all ingestion paths: file-size caps, MIME allowlists, binary-content rejection for text attachments, path-jailed file reads, and per-tenant ownership checks on every resource.
- Secrets remain server-side: provider credentials encrypted at rest, session tokens hashed, API tokens shown once at creation.

### Known limitations / not included
- **PPTX extraction** returns an empty text with an explicit warning (no native parser) — documented as partial.
- **Windows desktop (Tauri 2)** — blocked: no Rust/Cargo/MSVC toolchain installed. The installable PWA is a web app shell, not a native Windows package.
- **Mobile companion** — deferred.
- **Accessibility remediation** — partial improvements shipped in this phase; a complete WCAG audit and remaining remediation are still required.
- No LICENSE file exists in the repository; none was invented.
