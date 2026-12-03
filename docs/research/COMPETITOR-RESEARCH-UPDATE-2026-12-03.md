# CODX AI — Competitor & Provider Research Update
Date: 2026-12-03

## Competitor capability benchmarks

| Product | Documented capability worth benchmarking | CODX gap / action |
|---|---|---|
| OpenAI Codex | Multi-agent workflows, isolated worktrees, reusable skills and task execution | Add safe worktree lifecycle, agent handoff and review evidence |
| Claude Code | Subagents, hooks, MCP and reusable skills | Turn research-stage skills/MCP into permission-scoped, tested integrations |
| Cursor | Codebase-aware agent edits, checkpoints and multi-file work | Improve context ranking, diff review and recoverable edits |
| GitHub Copilot | Custom agents, scoped tools and MCP integrations | Add tenant/project-scoped tool profiles and transparent permission UI |
| Gemini CLI | Extensions, checkpoints and sandboxed execution | Build explicit runtime isolation and reversible execution |
| Continue | Separate model roles for chat, edit, autocomplete, embeddings and reranking | Separate model-purpose configuration from a single chat model selector |
| Devin | Plan/execute/review loop and browser-based validation | Add independent critic/test/review steps and evidence links |

Primary product references:
- OpenAI Codex: https://openai.com/codex/
- Claude Code: https://docs.anthropic.com/en/docs/claude-code/overview
- Cursor: https://cursor.com/features
- GitHub Copilot coding agent: https://docs.github.com/en/copilot
- Gemini CLI: https://github.com/google-gemini/gemini-cli
- Continue: https://docs.continue.dev/
- Devin: https://docs.devin.ai/

These are product capability references, not proof that CODX already implements equivalent behavior.

## Provider API compatibility findings

The current implementation adds eight named presets through a shared OpenAI Chat Completions adapter. This reduces setup friction but does not create eight native SDK integrations or guarantee feature parity.

- Groq documents an OpenAI-compatible base URL at https://api.groq.com/openai/v1. Some OpenAI fields are unsupported. https://console.groq.com/docs/openai
- OpenRouter documents a unified OpenAI-compatible API at https://openrouter.ai/api/v1. https://openrouter.ai/developers
- DeepSeek documents OpenAI-compatible configuration with base URL https://api.deepseek.com; reasoning/Responses features require separate compatibility work. https://api-docs.deepseek.com/quick_start/agent_integrations/
- Mistral documents an OpenAI-compatible endpoint under https://api.mistral.ai/openai/v1; it is in public preview and differs from the native Mistral API. https://docs.mistral.ai/inference/conversations/chat-completion
- xAI documents compatible REST APIs at https://api.x.ai/v1. https://api.x.ai/docs
- Together documents an API base at https://api.together.ai/v1; confirm model-list behavior and model-name requirements with live credentials before claiming full support. https://docs.together.ai/
- Fireworks documents an OpenAI-compatible inference API under https://api.fireworks.ai/inference/v1. https://docs.fireworks.ai/
- Cerebras documents OpenAI SDK compatibility with base URL https://api.cerebras.ai/v1; reasoning and streaming fields can be provider-specific. https://inference-docs.cerebras.ai/

## Implementation decisions

1. Use the shared adapter only where the provider documents a compatible request/response contract.
2. Do not advertise tools, vision, JSON mode, reasoning, embeddings or context sizes unless the provider/model explicitly reports and passes those capabilities.
3. Keep provider IDs separate in storage so each tenant can configure and remove each provider independently.
4. Keep custom gateway DNS pinning and local-network restrictions unchanged.
5. Add live smoke tests later using explicit user-provided credentials; never store keys in tests or repository files.
6. Build model-purpose routing (chat/edit/autocomplete/embedding/rerank) before claiming parity with Continue or Cursor.

## Desktop delivery status

The web application now has a PWA manifest and conservative offline app shell. It is installable in supported browsers but is not a native Windows desktop runtime. Tauri remains blocked until Rust, Cargo and the Windows C++ build toolchain are available and a full package can be built and launched.
