# Competitor feature matrix — 2026-11-29

Legend: **D** = official docs reviewed and feature explicitly documented; **P** = product/source listed, deeper verification pending; **—** = not assessed (not evidence of absence). Account/region/plan availability can vary.

| Platform | Coding agent | Research / citations | Files / project context | Tools / integrations | Persistent task / execution view | Desktop | Sources |
|---|---:|---:|---:|---:|---:|---:|---|
| ChatGPT | P | D | D | D | D | P | [Research FAQ](https://help.openai.com/en/articles/10500283-research-faq) |
| Gemini | P | D | D | D | D | D | [Help index](https://support.google.com/gemini/) |
| Meta AI | — | P | P | P | P | D (mobile + web) | [Announcement](https://about.fb.com/news/2025/04/introducing-meta-ai-app-new-way-access-ai-assistant/) |
| Groq | — | — | — | D (API/tool calling) | — | — | [API reference](https://console.groq.com/docs/api-reference) |
| Claude / Claude Code | D | P | D | D | P | P | [Claude Code docs](https://docs.anthropic.com/en/docs/claude-code/overview) |
| Devin | D | P | D | P | P | D (IDE session) | [Devin docs](https://docs.devin.ai/) |
| Cursor | D | P | D | D (MCP) | P | D (editor product) | [Cursor docs](https://docs.cursor.com/) |
| GitHub Copilot | D | D (repo research) | D | D | D (sessions/PR) | D | [Agent docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents) |
| Manus | P | P | P | P | P | — | [Product](https://manus.im/features) |
| Perplexity | P | D (research product) | P | P | P | — | [API docs](https://docs.perplexity.ai/) |
| Microsoft Copilot | P | P | P | P | P | P | [Support](https://support.microsoft.com/copilot) |
| Kimi Code | D | P | D | D | D | D (Windows documented) | [Kimi Code](https://www.kimi.com/code/docs/en/) |
| n8n | D (AI nodes) | P | D (workflow data) | D | D (history/retry) | — | [Docs](https://docs.n8n.io/) |
| CrewAI | D (agent orchestration) | P | P | D (tools/flows) | D (flow pattern) | — | [Docs](https://docs.crewai.com/) |
| Dify | P | P | D (knowledge) | D (workflow/apps) | P | — | [Docs](https://docs.dify.ai/) |

This matrix records research coverage rather than judging product quality. “D” means the cited official materials explicitly document the category at a high level; it does not guarantee feature parity for every plan or region.

## Current public-page review and CODX gaps — 2026-11-30

Priority: P0 = correctness/security gate, P1 = core product need, P2 = later expansion. Complexity: S/M/L are implementation estimates, not time guarantees. The status describes CODX evidence in this checkout, not parity.

| Competitor | Feature | Observed public behavior | Source URL | CODX equivalent / status | Priority | Complexity | Security consideration |
|---|---|---|---|---|---|---|---|
| ChatGPT | Chat, uploads, voice, research | Public page exposes these entry points; use requires login. | https://chatgpt.com/ | Chat/SSE exists; attachments and voice not verified. | P1 | M | Validate file size/type; never trust uploaded content as instructions. |
| Meta AI | Multimodal assistant | Product page was blocked; corporate page requested login. | https://www.meta.ai/ | No feature inference; CODX chat is text-oriented in current UI. | P2 | L | Permission and data-retention controls for media. |
| Gemini | Model family / multimodal | App required sign-in; public model page links agent and other modalities. | https://deepmind.google/technologies/gemini/ | Provider adapters exist; live discovery unverified. | P1 | M | Credentials encrypted; user-selected provider/model. |
| Claude | Artifacts / knowledge | Login page describes code/document creation and bringing knowledge. | https://claude.ai/ | Chat exists; artifacts/knowledge UI absent. | P2 | L | Scope knowledge per tenant and cite sources. |
| Grok / xAI | Coding agent demo / API | xAI public page showed a coding-agent-style demo; Grok app returned 403. | https://x.ai/ | No xAI adapter in current provider registry. | P2 | M | Treat provider credentials and actions separately. |
| Microsoft Copilot | Work-content integrations | Public product page describes connected work content and applications; app asks for sign-in. | https://www.microsoft.com/en-us/microsoft-copilot | No Microsoft connector verified. | P2 | L | Least-privilege OAuth, clear scopes and disconnect. |
| Perplexity | Research/search | Home extraction was image-only; no UI claims inferred. | https://www.perplexity.ai/ | Knowledge/RAG source exists; research workflow unverified. | P2 | L | Preserve URL provenance and SSRF defenses. |
| Kimi | Assistant / coding | Requested home produced no readable extraction. | https://www.kimi.com/ | No Kimi adapter verified. | P2 | M | No claim of current product parity. |
| Manus | Task creation / tool navigation | Public page offers creation categories, research, integrations, models, API and apps. | https://manus.im/ | Agent package exists; full execution lifecycle unverified. | P1 | L | Tool permissions and auditable task execution. |
| Jarvis Institute | Windows assistant / Android control | Public navigation lists Windows, Android, providers, setup and security documentation. | https://jarvis.institute/ | No desktop/mobile client present. | P2 | L | Mobile control must not imply unrestricted desktop access. |
| The Jarvis | Self-hosted assistant / messaging | Page describes server-hosted assistant over Telegram with calendar-like tasks. | https://www.thejarvis.ai/ | No messaging connector verified. | P2 | M | Separate product; external side effects require approval. |
| OpenAI Codex | Coding agent / review | Public product page promotes a coding partner, account-based onboarding. | https://openai.com/codex/ | CODX agent package is partial; complete coding task unverified. | P1 | L | Review diffs and approve writes/commands. |
| Claude Code | Permissions / cross-surface steering | Product page describes user-set permissions and steering/review across terminal, IDE, web and desktop. | https://www.anthropic.com/claude-code | Approval code exists; no E2E coding task yet. | P0 | L | Enforce permissions at tool boundary; audit each action. |
| Cursor | Task state / review | Public desktop/CLI demo shows in-progress, planning and review states. | https://cursor.com/ | Agent trace exists; real task state coverage is partial. | P1 | M | Display actual persisted state, never synthetic progress. |
| Windsurf | Product page | Requested URL redirected to Devin Desktop in web extraction. | https://windsurf.com/ | Not mapped; no Windsurf claims. | P2 | M | Attribute only after source identity is verified. |
| GitHub Copilot | Agent / code review / security | Public navigation groups agents with review, automation, quality and security. | https://github.com/features/copilot | GitHub connector absent; git workflows unverified. | P2 | L | Token scope, branch protection, no silent remote writes. |
| Devin | Cloud/local tasks / browser testing | Public page describes agent sessions, browser testing and bots. | https://devin.ai/ | Agent runtime exists partially; browser testing not implemented. | P2 | L | Browser actions require domain and permission boundaries. |
| Google Antigravity | Agent-first workspace | Public page links a web app and desktop download for developer/team workflows. | https://antigravity.google/ | No equivalent verified beyond workspace and task trace. | P2 | L | Local access and agent grants must be explicit. |
| Gemini Code Assist | Product availability | Requested URL redirected to a sunset documentation page. | https://cloud.google.com/products/gemini/code-assist | No availability claim or CODX equivalent. | P2 | — | Recheck official availability before provider planning. |
| Replit Agent | App creation / integrations | Public product navigation surfaces agent, databases, security and integrations. | https://replit.com/ | CODX project CRUD exists; app deployment not in scope. | P2 | L | Isolate generated code and environment secrets. |
| OpenCode | Model choice / open source | Public navigation exposes models, product, data and docs. | https://opencode.ai/ | Provider registry supports three families; local model not verified. | P1 | M | Protect model keys and distinguish local/network endpoints. |
| Cline | Desktop, IDE, CLI, MCP marketplace | Public navigation lists several clients and model/MCP discovery. | https://cline.bot/ | No tool/MCP marketplace. | P2 | L | Review server trust, tool scope and permission prompts. |
| Aider | Terminal pair programming | Public page describes codebase-aware terminal pair programming. | https://aider.chat/ | Codebase/agent packages exist; end-to-end flow absent. | P1 | L | Command argument allowlists; project-root jail. |
| Continue | Open-source coding agent | Public page states Continue joined Cursor and code remains open source. | https://www.continue.dev/ | No direct product equivalent; source may be a future interoperability reference. | P2 | M | Respect license and avoid unsupported compatibility claims. |
| Bolt | Prompt-led app creation | Public navigation surfaces app/web builders and prototyping. | https://bolt.new/ | No app generation/deploy workflow verified. | P2 | L | Generated applications need isolated previews. |
| Lovable | Product/app generation | Public page shows prompt examples and templates. | https://lovable.dev/ | No equivalent verified. | P2 | L | Keep generated code reviewable and user-owned. |
| n8n | Inspectable workflow / branch | Public page emphasizes step inspection and a human decision in an example. | https://n8n.io/ | No workflow execution subsystem verified. | P1 | L | Approval, retries and side-effect logs before connectors. |
| CrewAI | Agent framework | Public site links open-source, docs and enterprise. | https://www.crewai.com/ | Multi-agent package exists, execution unverified. | P2 | L | Bound delegation; child agents cannot raise permissions. |
| Dify | Agent management | Public site surfaces product, docs, pricing and account entry. | https://dify.ai/ | No visual agent studio; API runtime partial. | P2 | L | Tenant-scoped credentials and logs. |
| LangGraph | Durable orchestration | Public page describes a low-level runtime balancing control and agency. | https://www.langchain.com/langgraph | CODX state machine exists; persistence/recovery needs more tests. | P1 | L | Explicit transitions and idempotent recovery. |
| AutoGen | Official page unavailable | Requested URL redirected to unrelated example.com; no behavior inferred. | https://microsoft.github.io/autogen/ | No equivalent claim. | P2 | — | Verify official source before adopting patterns. |
| LlamaIndex | Parsing / document extraction | Public page surfaces parsing, extraction, local open-source parsing and docs. | https://www.llamaindex.ai/ | Ingestion/RAG code exists; tests and UI missing. | P1 | L | Bound file parsing resources and preserve provenance. |
| Langflow | Visual builder | Public page links low-code use cases, docs and releases. | https://www.langflow.org/ | No workflow canvas/runtime. | P2 | L | Validate graph nodes and cap execution resources. |
| Flowise | Product lifecycle | Public page announces sunset. | https://flowiseai.com/ | Not a recommended dependency. | P2 | — | Avoid introducing a sunset dependency. |
| MCP | Tool protocol / registry | Docs expose specification, extensions and registry. | https://modelcontextprotocol.io/ | MCP server client absent. | P2 | L | Trust, consent, scopes, server identity, argument validation. |
| OpenAI Agents SDK | Agents/tools/sandbox docs | Docs expose agent, tools, memory and sandbox concepts. | https://openai.github.io/openai-agents-python/ | TS agent package differs; no compatibility claim. | P2 | L | Sandbox isolation is stronger than in-process approval. |
| Electron | Desktop runtime | Official page describes bundled Chromium/Node and installer tooling. | https://www.electronjs.org/ | No desktop app. | P1 | L | Renderer isolation, CSP, narrow IPC. |
| Tauri | Desktop runtime | Official page promotes existing frontend support, security and native rendering. | https://tauri.app/ | No Tauri project or Rust prerequisite found. | P1 | L | Scoped commands and capability policy. |
| Ollama | Local model runtime | Public page describes local/cloud model access. | https://ollama.com/ | No Ollama adapter verified. | P2 | M | Treat local endpoint as untrusted network input. |
| LM Studio | Local agent / coding | Public page describes local agent work, coding, automation, computer control and voice. | https://lmstudio.ai/ | No local runtime adapter verified. | P2 | M | Local endpoints still need authentication/host checks. |
| Hugging Face | Model / dataset hub | Public page exposes models, datasets, apps, providers, endpoints and compute. | https://huggingface.co/ | Dataset package exists; hub integration absent. | P2 | L | Verify model licenses, artifacts, and dataset privacy. |
| llama.cpp | Local inference | Official repository describes C/C++ LLM inference. | https://github.com/ggml-org/llama.cpp | GGUF parser exists, inference runtime absent. | P2 | L | Model files are untrusted; resource limits matter. |

## Feature-theme evidence and implementation priority

| Theme / observed examples | CODX current equivalent | Status | Priority / complexity | Security focus |
|---|---|---|---|---|
| Visible plans, task state and review (Codex, Claude Code, Cursor, Devin) | Agent state/task trace and file approvals | PARTIALLY IMPLEMENTED | P0 / L | Tool-boundary approval, persisted state, isolated command runner |
| Sources and document context (ChatGPT, Gemini, Perplexity, LlamaIndex) | Knowledge/RAG package | IMPLEMENTED BUT NOT VERIFIED | P1 / L | SSRF, provenance, citation grounding, parser limits |
| Model catalog and local/cloud runtimes (OpenCode, HF, Ollama, LM Studio) | Three provider adapters, provider settings | PARTIALLY IMPLEMENTED | P1 / M | Key encryption, endpoint allowlisting, no surprise spend |
| Tool discovery and workflows (Cline/MCP, n8n, Dify) | Typed internal tools only | MISSING as product UI/runtime | P2 / L | Per-tool consent, server trust, audit and revoke |
| Desktop and mobile access (Jarvis variants, Antigravity, Electron/Tauri) | Responsive web source only | MISSING | P2 / L | IPC/file permission design, secure auth and updates |
