# CODX AI — Implementation Status

Updated: 2026-12-03

## Current implementation phase

This update extends the verified web/API workspace without claiming that every researched competitor capability or provider-specific API feature is complete.

### Provider coverage
- Native adapters remain available for OpenAI, Anthropic and Google Gemini.
- Added named OpenAI-compatible adapter presets: Groq, OpenRouter, DeepSeek, Mistral AI, xAI, Together AI, Fireworks AI and Cerebras.
- Existing custom OpenAI-compatible gateway configuration remains available for local gateways such as FreeLLMAPI.
- The new presets share the OpenAI Chat Completions contract. Provider-specific extensions, reasoning fields, multimodal variants, rate limits and tool-call differences are not yet fully normalized.
- Mock discovery tests verify endpoint construction, auth header and provider/model identity. They do not prove live credentials, model access, billing, real streaming or provider-specific tool support.

### Web application and accessibility
- Added PWA manifest, service-worker registration, offline shell and install shortcuts.
- Service worker only caches same-origin app shell/static assets; API requests are excluded to avoid caching authenticated or user data.
- PWA offline page explains that conversations, providers and projects require a live API connection.
- Added skip navigation and main-content targets across authenticated pages.
- Project creation modal supports initial focus, Escape close, Tab containment and focus restoration.
- Agent mode radio group supports arrow-key navigation and roving tab index.
- Streaming state includes a polite screen-reader announcement; scroll motion is no longer forced smooth.
- Improved light-theme semantic text colors. This is partial accessibility remediation, not a complete WCAG conformance audit.

## Verification evidence
- Full test suite: PASS, 95/95 tests across 8 files, including 19 provider adapter tests and 11 API integration tests.
- Production build: PASS across all 8 workspaces; Vite production bundle emitted successfully.
- TypeScript build/typecheck: PASS across all 8 workspaces; standalone workspace typecheck also passed before the final modal-focus-only edit, which was then recompiled in the production build.
- Playwright: PASS, 1 browser journey. It verifies registration/login, provider/model setup, projects, conversation search/rename, text attachment, streaming, logout/relogin, PWA manifest/icon/service-worker asset and project-dialog keyboard focus.
- ESLint: PASS, 0 errors and 13 existing explicit-any warnings.
- Production dependency audit: PASS, 0 vulnerabilities.
- Final Vite bundle: 361.98 kB JS (110.73 kB gzip), 17.94 kB CSS (4.39 kB gzip).

## Honest capability status

| Area | Status |
|---|---|
| Gemini / Anthropic / OpenAI | Native adapters; deterministic tests |
| Groq / OpenRouter / DeepSeek / Mistral / xAI / Together / Fireworks / Cerebras | OpenAI-compatible presets; mocked discovery tests only |
| Custom OpenAI-compatible gateway | Implemented; local pinned transport tests; live FreeLLMAPI credentials not tested |
| Model discovery | Implemented for registered adapters; depends on live account credentials |
| Chat and SSE streaming | Implemented; deterministic tests; live provider variance not fully verified |
| Coding agent approvals/checkpoints | Implemented; integration-tested |
| PWA installable shell | Manifest, icon, service-worker asset and offline fallback implemented; static assets verified in browser; actual install/offline runtime still needs production-mode browser verification |
| Native Windows desktop (Tauri) | Blocked: Rust/Cargo/MSVC toolchain missing; no native package produced |
| Ollama inference | Not implemented |
| GGUF inference | Not implemented; binary inspection is not model execution |
| Knowledge/RAG | Ingestion/retrieval path exists; evaluation depth, vector/hybrid retrieval and reranking remain limited |
| Uploads | Chat UI accepts TXT/Markdown/CSV/JSON up to 250 KB; backend PDF/DOCX/XLSX extraction exists; PPTX partial |
| Image/video/audio generation | No complete end-user workflow |
| Skills/MCP marketplace | Partial/research-stage; no production marketplace claim |

## Security invariants
- Keep custom gateway URL validation and connection-level DNS pinning.
- Only the explicit custom gateway provider may target local/LAN endpoints; cloud metadata and link-local targets remain blocked.
- Service worker must never intercept/cache API responses.
- Tree-sitter runtime can load grammars by WASM path, but this checkout does not bundle a universal language-pack catalogue; do not claim every programming language is supported.
- Never commit .env, API keys, local database files, WAL/SHM files, test artifacts or build outputs.

## Remaining work
1. Add a production-mode browser test that activates the service worker, forces offline navigation and inspects Cache Storage; current Playwright coverage verifies manifest/icon/worker assets and API-cache exclusion but does not activate the worker in production mode.
2. Run real provider smoke tests only with user-supplied credentials; verify model listing, chat, streaming, cancellation, tools, vision and usage separately.
3. Add provider-specific adapters/normalizers for nonstandard reasoning, tool, multimodal and model-list contracts.
4. Implement native Tauri desktop after a compatible Rust/Cargo/MSVC toolchain is available; do not label PWA as native desktop.
5. Implement Ollama inference with its own API contract and streaming tests; local GGUF inference requires a verified runtime, lifecycle, cancellation and resource limits.
6. Complete WCAG review, richer file attachments and PPTX parsing.
7. Add RAG evaluation, vector/hybrid retrieval, reranking and source-quality scoring.
8. Implement real skills/MCP management, automation and multimedia provider workflows before exposing those panels.
