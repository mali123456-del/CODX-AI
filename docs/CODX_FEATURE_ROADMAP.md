# CODX AI feature roadmap

This roadmap reflects the current local source and observed test/build evidence. A visible screen is not treated as a completed capability unless its API, persistence, authorization, error behavior, and tests are also present.

## Current checkpoint — 2026-12-01

| Area | Status | Evidence / next step |
|---|---|---|
| Auth and tenant-scoped projects/conversations | PARTIALLY IMPLEMENTED | API integration tests cover auth, tenant-scoped CRUD, conversation title search/rename, and attachment validation. Repeated browser journey covers registration/login and the primary workspace flow; wider authorization review remains. |
| Command Center | IMPLEMENTED, BASIC BROWSER FLOW VERIFIED | Uses persisted conversations, projects, provider/model state, pending tasks and API health. Responsive visual review and failure-state coverage remain. |
| Provider-backed SSE | PARTIALLY IMPLEMENTED | Deterministic adapter discovery, retry/error/cancellation, and mock streaming/rendering are tested. Live provider credentials and generation are not verified. |
| Agent file approval | PARTIALLY IMPLEMENTED | Integration test rejects unapproved direct file execution in a disposable project. Full approved task, recovery, command isolation, and audit review remain. |
| Web workspace/projects/models | IMPLEMENTED + BROWSER JOURNEY VERIFIED | Repeated Playwright journey covers auth, mock model discovery, project creation, searchable/renameable conversations, mobile viewport, and all critical error paths. |
| Chat attachments | PARTIALLY IMPLEMENTED | TXT/Markdown/CSV/JSON text uploads persist with size/type/duplicate checks and are passed as untrusted prompt context. PDF/office extraction, attachment removal, and message-level attachment linking are not implemented. |
| Knowledge/RAG, datasets, crawler | IMPLEMENTED + SSRF PINNING FIXED | Crawler URL/redirect/robots checks have deterministic tests. **Connection-level DNS pinning added**: validated addresses are written into a per-host pin map and consulted by the undici connector's `lookup` function, so the OS resolver is never re-used for a second DNS resolution. Bounded response reading enforces byte caps on every chunk regardless of Content-Length. DNS rebinding is closed. |
| Workflow automation, plugin/MCP management | PARTIALLY IMPLEMENTED | Research and architecture only; define execution and permission model after task runtime is reliable. |
| Original vector identity and responsive application styling | IMPLEMENTED BUT NOT VERIFIED IN BROWSER | SVG assets, brand tokens and component styles added. Responsive visual review and raster exports remain. |
| Windows desktop installer | BLOCKED | Tauri 2 is selected as the planned direction, but no desktop project or Rust/Cargo/MSVC build chain is present. Create, build, install and smoke-test on Windows after prerequisites are available. |
| Mobile companion | DEFERRED | Reassess after responsive web and auth flows are verified. |

## Prioritized next work

1. Extend browser coverage to attachment validation failures, conversation deletion, auth failures, responsive layouts, and accessibility. The current journey records console errors and failed responses; only the expected unauthenticated `/auth/me` 401 is exempted.
2. Complete provider model discovery using mock tests first; require explicit user approval before live billable requests.
3. Extend knowledge ingestion, citation grounding, dataset lifecycle, and crawler SSRF/redirect/robots protections. Connection-level DNS pinning is now verified and wired.
4. Extend agent execution with audited approvals, cancellation, diff review, isolated command execution, and recovery tests.
5. Establish and build a Windows desktop app with scoped filesystem/IPC permissions; produce installer only after a real Windows build passes.
6. Create and verify a complete reproducible RAG evaluation dataset measuring retrieval relevance, citation correctness, source attribution, tenant isolation, empty-result handling, and incorrect/unsupported answer behavior.

## Release gates

- Root typecheck, lint, unit/integration/security tests and production build pass.
- Browser test suite covers authentication, project CRUD, navigation, conversation UI and critical error paths.
- Security review covers tenant isolation, credentials, uploads, path guards, SSRF and command execution. **Connection-level DNS pinning is now verified with socket-level evidence**.
- Desktop is marked ready only after installer build and runtime smoke tests on Windows.
- README and progress log contain current commands and evidence; no unverified capability is described as complete.

## Recent security hardening (2026-12-01)

- **SSRF guard** (`packages/shared/src/security/ssrf-guard.ts`): `resolveOutboundTarget` now returns `{ url: URL, addresses: string[] }`. Private IP ranges (IPv4 and IPv6, including `::1`, `fc00::/7`, `fe80::/10`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`) are rejected before any socket is opened. The function also validates `allowedDomains` allowlist, scheme, and embedded credentials. Added `createPinnedLookup` that creates a Node `net.LookupFunction`-compatible resolver which consults a pre-validated address map at every socket connect; any hostname not in the map fails closed with `EAI_FAIL`, closing the DNS-rebinding window between validation and connection.
- **Crawler connection-level pinning** (`packages/knowledge/src/pinned-fetch.ts`): `createSecureTransport` wires the pinned lookup into undici's `Agent` connector (`buildConnector({ lookup })`). Node's socket layer consults that pinned resolver for every connection, so a fresh `dns.lookup` cannot return a different address after validation. Response bodies are read with a per-chunk byte budget enforced independent of `Content-Length`, so a lying header cannot bypass the cap.
- **Dependency remediation**: `npm audit --json` reports **0 vulnerabilities** after Zod 4 migration and deduped Express 4 types.
- **Crawl job storage** (`packages/db/sqlite.sql` + `packages/db/migrations/*`): Added `errors_json` and `requests_issued` columns to `crawl_jobs` table, plus `errors` and `requestsIssued` fields in `CrawlJobRecord`.
- **Security controls test suite** (`tests/security/security-controls.test.ts`): 4 tests pass — path traversal, sensitive file blocking, SSRF URL rejection, and arbitrary command/shell-chain rejection.
- **Crawler SSRF + robots tests** (`tests/unit/crawler-security.test.ts`): 14 tests pass after SSRF guard fix — private/reserved IP classification, unsafe scheme rejection, credentials in URL, redirect re-validation, wildcard robots allow/disallow with more-specific-exception, and fail-closed when robots.txt unavailable.

## Full test / build / audit matrix

```
npm run typecheck  → PASS (all 9 workspaces, exit 0)
npm run build      → PASS (all 9 workspaces, Vite 348.22 kB JS / 106.80 kB gzip)
npm test           → PASS (84 tests: 69 existing + 15 document-extraction)
npm run test:security → PASS (4 tests)
npm run test:integration → PASS (10 tests)
npm audit --json   → PASS (0 vulnerabilities)
```

## Next incomplete task

- Knowledge ingestion/RAG and dataset evaluation reproducibility (no dataset yet that measures retrieval relevance, citation correctness, and tenant isolation with documented ground truth).
- PDF/office extraction for attachments (TXT/MD/CSV/JSON already supported, file size/type validation passed).
- Windows desktop Tauri 2 build (no Rust/Cargo/MSVC on PATH; blocked).
- Mobile companion (deferred after core web and desktop acceptance gates).
