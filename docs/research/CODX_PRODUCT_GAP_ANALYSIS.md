# CODX product gap analysis — 2026-11-30

## Current evidence in CODX source

The repository contains a React/Vite web app, Express API, shared security helpers, SQLite/PostgreSQL stores, Gemini/Anthropic/OpenAI provider adapter source, codebase, agent and knowledge packages. The November 30 baseline passed all-workspace typecheck/build and 13 unit/integration tests. API boundary tests cover auth, projects/conversations, tenant isolation, malformed routes, mock SSE/cancellation and approval. These results verify only those tested paths, not complete product workflows.

## Highest priority gaps

1. **Browser proof:** there is no dedicated Playwright setup and Chromium is missing. Login, project UI, navigation, chat view, console, and network failures remain unverified.
2. **Dependency security:** previous audit findings for Vitest/tinypool, Drizzle, Zod, and diff were remediated with compatible upgrades/migration; latest `npm audit` reports zero vulnerabilities. Continue reviewing advisories on future upgrades.
3. **Development startup:** Node 26.13.1 is running in this environment; direct `os.userInfo()` fails with `uv_os_get_passwd ENOMEM`. Compiled API runs, but source-watch startup is blocked before app initialization.
4. **End-to-end agent proof:** approval test protects a disposable file from unapproved execution, but no full approved coding task, command sandbox, checkpoint restore, or recovery journey is verified.
5. **Knowledge and research:** knowledge package is present, but ingestion/retrieval, citation correctness, datasets, and crawler SSRF behavior need tests and UI evidence.
6. **Provider hub:** three provider adapter families exist; live discovery is unverified. No paid calls were made.
7. **Desktop:** no desktop source directory, Cargo manifest, Tauri project, or Electron package exists; native app and installer are missing.
8. **Automation and integrations:** no verified workflow builder, plugin lifecycle, or MCP client. Defer until runtime security and core task persistence are proven.
9. **Visual system:** source classes were not styled by the existing stylesheet. Added application component styles and CODX SVG identity; browser rendering and accessibility still need verification.

## Preserve

Keep existing package boundaries and tenant-aware store abstractions, provider capability registry, encrypted provider credentials, task state machine/tool approval and file-change recording, and current Ask/Plan/Agent/Debug concepts. Avoid replacement absent measured evidence.

## Prioritization

P0: address dependency findings and development startup; configure browser E2E. P1: test API and web flows in a browser, including keyboard/mobile behavior. P2: verify approved coding task, diff, cancellation and recovery. P3: test knowledge/crawler with hostile fixtures and verify citation provenance. P4: exercise a real provider only with explicit approval and user credentials. P5: decide and build desktop only with prerequisites; defer mobile until responsive web and auth are proven.
