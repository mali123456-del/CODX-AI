# CODX AI — Competitor-Informed Gap Analysis

Research references reviewed for product direction (official documentation first):

- OpenAI Codex: https://openai.com/index/introducing-the-codex-app/ and https://developers.openai.com/codex/
- Claude Code: https://code.claude.com/docs/
- Cursor: https://cursor.com/docs/
- GitHub Copilot: https://docs.github.com/en/copilot
- Gemini API: https://ai.google.dev/gemini-api/docs
- xAI API: https://docs.x.ai/
- Model Context Protocol: https://modelcontextprotocol.io/docs/
- LiteLLM provider catalog: https://docs.litellm.ai/docs/providers/
- Vercel AI SDK: https://sdk.vercel.ai/docs
- Ollama API: https://github.com/ollama/ollama/blob/main/docs/api.md
- llama.cpp: https://github.com/ggml-org/llama.cpp

## Reusable product patterns
- **Codex / Claude Code / Cursor / Copilot:** inspect-first coding agents, explicit plans, multi-file edits, terminal/test execution, diffs, approvals, checkpoints and task traces.
- **ChatGPT / Gemini / Claude / Grok / Meta AI:** clear model identity, multimodal capability disclosure, conversation continuity and understandable provider settings.
- **LiteLLM / AI SDK:** normalized provider interfaces, model discovery, streaming, capability metadata and consistent error handling.
- **MCP ecosystem:** tools should be permission-scoped, inspectable and user-approved rather than silently gaining access.

## CODX current strengths
- Multi-tenant API and database foundations.
- Conversation streaming and provider abstraction.
- Agent task lifecycle with approvals, diffs and checkpoints.
- Project/codebase and knowledge ingestion foundations.
- Security controls for crawler targets, path access, credentials and now pinned custom provider endpoints.

## Highest-priority gaps
1. Gateway/provider management needs update/edit, health status, capability verification and clear error recovery.
2. Agent workspace needs more visible plan/diff/test/approval progression and a stronger real browser verification matrix.
3. Chat attachments need richer PDF/Office/image handling and explicit extraction status.
4. Knowledge needs a repeatable evaluation dataset, retrieval metrics, hybrid search and reranking.
5. MCP/skills need signed/verified manifests, permission scopes, user approval, audit trails and lifecycle controls.
6. Multimedia creation needs real provider-backed image/audio/video jobs, not decorative panels or mocked buttons.
7. Local inference needs real Ollama/llama.cpp runtime adapters, cancellation, memory limits and health checks.
8. Responsive/accessibility review needs keyboard, screen-reader, contrast and mobile interaction evidence.

## Product rules
- Treat 40+ providers as a future target, not a current implemented count.
- Never invent model names, prices, context windows, modality flags or availability. Use live discovery and mark unknown capabilities unknown.
- Never silently switch a user-selected model. Any fallback must be explicit and auditable.
- Do not expose feature panels until the backend, permissions, failure states and tests exist.
- Competitor-inspired workflows must use original CODX design and code, not copied logos, UI assets or proprietary source.
