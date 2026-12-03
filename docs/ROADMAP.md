# CODX AI — Implementation Roadmap

CODX AI is built in dependency-aware phases:

1. **Phase 0 — Bootstrap:** Monorepo workspaces, strict TypeScript, ESLint 9, Vitest, environment templates, documentation skeleton.
2. **Phase 1 — Foundation:** `packages/shared` (security guards, crypto, error taxonomy), `packages/db` (PostgreSQL Drizzle schema + migrations + explicit local `node:sqlite` repository), `apps/api` (Express `/api/v1`, session/token auth, tenant isolation, audit logging).
3. **Phase 2 — Providers:** Common adapter interface, Gemini / Anthropic / OpenAI adapters, live model discovery, capability registry, encrypted BYOK storage, token/cost usage & budget limits.
4. **Phase 3 — Unified Chat:** Conversations, messages, SSE streaming, model/provider selection, attachments, search, session export.
5. **Phase 4 — Agent Engine:** Persistent task state machine, validated transition graph, structured planner, typed tool registry, approval enforcement, pause/resume/cancel/crash recovery, configurable execution limits.
6. **Phase 5 — Codebase Intelligence:** Repository scanner, secret-exclusion filter, ripgrep/regex search, Tree-sitter WASM + AST symbol indexer, dependency graph, hybrid context retrieval, incremental updates.
7. **Phase 6 — Coding Agent:** Ask / Plan / Agent / Debug modes, path-jailed file operations, unified diff generator, checkpoints with conflict-safe restoration, test/command execution.
8. **Phase 7 — Multi-Agent System:** Coordinator + bounded specialist agents with non-escalating permissions and conflict detection.
9. **Phase 8 — Skills, Rules & Hooks:** Reusable skills, global/project/agent instructions, deterministic lifecycle hooks.
10. **Phase 9 — Projects & Frontend Workspace:** React + Vite + TanStack Query + Zustand unified workspace (Chat & Agent, Projects, Models & Settings) + GitHub integration.
11. **Phase 10 — Knowledge, RAG & Datasets:** Document upload, chunking, hybrid search, verified citations, dataset versioning & sensitive-data scan.
12. **Phase 11 — Crawler & External Tools:** SSRF-hardened web crawler (`robots.txt`, DNS/IP/redirect validation), external API tool controls.
13. **Phase 12 — GGUF & Desktop:** Binary GGUF header parser, hardware/runtime detection, Tauri 2 Windows desktop companion with scoped Rust commands.
14. **Phase 13 — Security & OpenAPI:** Full security audit, scoped API tokens, rate limiting, OpenAPI 3.1 spec.
15. **Phase 14 — Final QA:** Unit, integration, security, API smoke, Playwright browser E2E, production builds, and honest final verification report.
