# Competitor research — 2026-11-29 and 2026-11-30

## Scope and evidence

Official public product and help documentation was reviewed on the access date above. Vendor documentation describes advertised capabilities and can be plan, region, version, or rollout dependent. Public documentation does not establish private implementation details; no frontend/backend framework assumptions are made. This is a focused desk review, not a complete visual audit of authenticated product interfaces.

## Findings by platform

| Platform | Verified public product patterns relevant to CODX | Unknown / qualification | Sources |
|---|---|---|---|
| ChatGPT | Deep Research can follow a user-steered plan, use selected sources and produce cited structured results; connected sources and availability depend on account/workspace. | Exact entitlement varies by plan, region and workspace. | [Deep research](https://help.openai.com/en/articles/10500283-research-faq), [connectors and MCP release notes](https://help.openai.com/en/articles/6825453-chatgpt-for-developers) |
| Gemini | Help index lists file analysis, project notebooks, Deep Research, Canvas, connected apps, skills, schedules, memory controls and desktop/mobile experiences. Gems are documented as transitioning to skills in November 2026. | Rollout and platform feature parity vary; no internal architecture claim. | [Gemini Apps Help](https://support.google.com/gemini/), [Gems guide](https://support.google.com/gemini/answer/15236321?hl=en) |
| Meta AI | Official announcement describes voice/text assistant, personalization/memory controls, Discover and continuity between app and web; document editor/import were described as tests in select countries. | Feature availability is regional and rollout-specific; primarily consumer/social creative use, not a coding workbench. | [Meta AI app announcement](https://about.fb.com/news/2025/04/introducing-meta-ai-app-new-way-access-ai-assistant/) |
| Groq | GroqCloud offers an API with model listing and chat completions; it is model inference infrastructure, not the Grok assistant. | Catalog, usage limits and pricing can change. | [Groq API reference](https://console.groq.com/docs/api-reference), [quickstart](https://console.groq.com/docs/quickstart) |
| Claude | Claude product and Claude Code are distinct experiences. Claude Code docs describe repository-oriented coding workflows; official API/MCP capabilities are documented separately. | Auth, plans, models and feature availability are product-specific. No internal stack inferred. | [Claude Code overview](https://docs.anthropic.com/en/docs/claude-code/overview), [Anthropic API docs](https://platform.claude.com/docs/en/api/overview) |
| Devin | Official docs expose an IDE workflow and settings/profile import for work in Devin sessions. | This pass did not verify every agent capability, plan limit or public architecture detail. | [Devin IDE settings](https://docs.devin.ai/collaborate-with-devin/vscode-profiles), [Devin docs](https://docs.devin.ai/) |
| Cursor | Public docs cover agent, codebase context and extensibility; its product is an editor-centered coding workflow. | Detailed current feature/plan parity requires a separate page-by-page review; implementation framework unknown. | [Cursor docs](https://docs.cursor.com/), [MCP docs](https://cursor.com/docs/mcp) |
| GitHub Copilot | Agents can research repositories, plan, iterate on branches, expose session progress and produce reviewable pull requests; additional cloud features require supported paid plans/policies. | Capabilities differ across IDE, CLI, desktop app, GitHub cloud, plan and repository policy. | [Agent workflows](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents), [agent concepts](https://docs.github.com/en/copilot/concepts/agent-capabilities/about-agents/about-github-copilot-agents) |
| Manus | Included in this research roster; official site advertises an autonomous general task agent. | Deep documentation and exact feature/plan limits not independently verified in this pass. | [Manus product](https://manus.im/), [features](https://manus.im/features) |
| Perplexity | Product is research/search oriented; its public API documentation supports developer access patterns. | Product browsing UI and API capabilities are distinct; region/plan terms not audited here. | [Perplexity API docs](https://docs.perplexity.ai/) |
| Microsoft Copilot | Included in roster; official support describes consumer and Microsoft 365 experiences with account and licensing distinctions. | This pass did not verify current feature parity or desktop technology. | [Copilot support](https://support.microsoft.com/copilot), [Copilot](https://copilot.microsoft.com/) |
| Kimi | Kimi Code docs describe desktop, CLI and VS Code workflows, local project access, code reading/editing/commands, model choices and API access; docs list Windows support. | Membership quota/API key use are separate; rapidly changing model catalog. | [Kimi Code overview](https://www.kimi.com/code/docs/en/), [docs index](https://www.kimi.com/en/help/kimi-code/code-docs-index) |
| n8n | Workflow automation combines app/API integrations and AI capabilities; execution history supports filtering and retry, with feature availability dependent on plan/hosting. | Workflow editor UI itself was not visually benchmarked in this pass. | [n8n docs](https://docs.n8n.io/), [execution history](https://docs.n8n.io/workflows/executions/all-executions/) |
| CrewAI | Included for agent/crew/flow orchestration patterns; official docs are the primary reference. | Exact current capabilities and UI were not fully reviewed in this pass. | [CrewAI docs](https://docs.crewai.com/) |
| Dify | Included for application building, workflow and knowledge/RAG patterns; official docs are primary reference. | Exact feature and deployment entitlement was not fully reviewed in this pass. | [Dify docs](https://docs.dify.ai/) |

## Cross-product observations

- Strong coding experiences make project context and proposed changes visible, then keep edits reviewable.
- Research systems expose sources and let people steer a plan; citations are part of the result, not a hidden retrieval step.
- General assistants increasingly combine projects, files, persistent context, scheduled tasks, voice and connected apps. These are not all appropriate for CODX's first release.
- Long-running or delegated work benefits from visible state, logs, pause/steer controls and explicit completion evidence.
- Workflow products expose execution history and failure/retry states. CODX should not build a visual workflow canvas until the core task runtime is dependable.
- Brand visuals and exact layouts are intentionally not reproduced. We did not capture screenshots in this desk review.

## Research completion status

**Coverage: 15/15 named platforms have an official source entry. Depth is uneven.** ChatGPT, Gemini, Meta AI, Groq, GitHub Copilot, and Kimi received focused documentation review. Claude, Devin, Cursor, Manus, Perplexity, Microsoft Copilot, n8n, CrewAI and Dify have source-anchored initial entries but require deeper feature-by-feature and UI verification before detailed product decisions. No claim of exhaustive competitor research is made.

## Official product-site inspection — 2026-11-30

The requested public product URLs were opened directly. This pass inspected accessible public landing/product pages and their visible navigation or demos. It did **not** sign into accounts, interact with private dashboards, install desktop applications, or inspect every linked tab/documentation page. A site-fetch result is not evidence of private UI or all advertised feature behavior. The summary below records the visible evidence and access limits.

| Product / site opened | What was visible on the official page | Access limit / source |
|---|---|---|
| ChatGPT | Public home exposed chat, image creation, plugins, deep research, settings, voice and file/image input prompts; actions requested login. | [chatgpt.com](https://chatgpt.com/) and [GPTs](https://chatgpt.com/gpts) (GPT page had no readable page text); [OpenAI](https://openai.com/) |
| Meta AI | Product endpoint returned HTTP 403; Meta AI corporate page requested login in this fetch. | [Meta AI](https://www.meta.ai/), [Meta AI company page](https://ai.meta.com/) |
| Gemini | App page exposed sign-in only; DeepMind model page described Gemini as a model family and linked other modality/model products. | [Gemini](https://gemini.google.com/), [DeepMind Gemini](https://deepmind.google/technologies/gemini/) |
| Claude | Login page showed artifact creation for websites, graphics, documents and code, plus knowledge and team collaboration headings. | [Claude](https://claude.ai/), [Anthropic](https://www.anthropic.com/) |
| Grok | Grok app returned HTTP 403; xAI page exposed product/API/docs navigation and a coding-agent-style public demo. | [Grok](https://grok.com/), [xAI](https://x.ai/) |
| Microsoft Copilot | Consumer page required sign-in; Microsoft page described work-content/app connection and agent/security/plans navigation. | [Copilot](https://copilot.microsoft.com/), [Microsoft product page](https://www.microsoft.com/en-us/microsoft-copilot) |
| Perplexity | Home page returned only an image element in readable extraction; no workspace claims inferred. | [Perplexity](https://www.perplexity.ai/) |
| Kimi | Home page had no readable text in extraction; no private workspace claims inferred. | [Kimi](https://www.kimi.com/) |
| Manus | Public home showed creation entry points for slides, websites, games, video and design, and links for web app, research, integrations, models, docs, API, downloads and pricing. | [Manus](https://manus.im/) |
| Jarvis Institute | Public navigation described a Windows assistant, Android companion, provider choices, setup/dashboard/security guides and pricing. | [Jarvis Institute](https://jarvis.institute/) |
| The Jarvis | Public page described a self-hosted assistant controlled through Telegram and showed examples involving calendar/reminders and image-based health logging. | [The Jarvis](https://www.thejarvis.ai/) — distinct product from Jarvis Institute |
| OpenAI Codex | Public product page framed Codex as a coding partner and linked account-based onboarding. | [Codex](https://openai.com/codex/) |
| Claude Code | Public page described multi-day coding tasks, user-set permissions, and steering/review from desktop, terminal, IDE, Slack or web; OS list included macOS, Linux and Windows. | [Claude Code](https://www.anthropic.com/claude-code) |
| Cursor | Public page exposed an interactive desktop/CLI demo with task states such as in progress, planning and ready for review. | [Cursor](https://cursor.com/) |
| Windsurf | Requested URL redirected to a Devin Desktop page in this fetch; this is not treated as verified Windsurf behavior. | [Windsurf](https://windsurf.com/) — redirect limits product attribution |
| GitHub Copilot | Public page organized product navigation around agents, code review, automation, code quality and security. | [GitHub Copilot](https://github.com/features/copilot) |
| Devin | Public page described cloud/local agent work and browser-based testing; public feature imagery included bots. | [Devin](https://devin.ai/) |
| Google Antigravity | Public page described an agent-first developer/team product, with a web app and desktop download. | [Antigravity](https://antigravity.google/) |
| Gemini Code Assist | Requested product URL redirected to a sunset documentation page in this fetch. This product URL should not be treated as a current availability promise. | [Gemini Code Assist](https://cloud.google.com/products/gemini/code-assist) |
| Replit Agent | Public navigation exposed Agent, databases, security, integrations and app-building use cases. | [Replit](https://replit.com/) |
| OpenCode | Public navigation exposed docs, models, data, subscriptions, enterprise and product information for an open-source coding agent. | [OpenCode](https://opencode.ai/) |
| Cline | Public navigation listed desktop, cloud, IDE, CLI, SDK, plans, MCP marketplace and models. | [Cline](https://cline.bot/) |
| Aider | Public page described terminal pair programming over existing/new codebases and linked features and docs. | [Aider](https://aider.chat/) |
| Continue | Public page stated the project joined Cursor and that its open-source codebase remains available. | [Continue](https://www.continue.dev/) |
| Bolt | Public navigation exposed app/website building, prototyping, SaaS and pricing. | [Bolt](https://bolt.new/) |
| Lovable | Public page showed prompt-led product/app building examples and templates. | [Lovable](https://lovable.dev/) |
| n8n | Public page described inspectable workflow steps and execution transparency; examples showed a task branching to a human decision in Slack. | [n8n](https://n8n.io/) |
| CrewAI | Public page linked enterprise, open source, docs, pricing and resource areas. | [CrewAI](https://www.crewai.com/) |
| Dify | Public page linked product, docs, pricing and sign-in/start actions for an agent-management platform. | [Dify](https://dify.ai/) |
| LangGraph | Public page positioned LangGraph as a low-level runtime/orchestration framework and highlighted balancing agent control and agency. | [LangGraph](https://www.langchain.com/langgraph) |
| AutoGen | Requested GitHub Pages URL redirected to an unrelated example.com target in this fetch. No product behavior inferred from it. | [AutoGen](https://microsoft.github.io/autogen/) |
| LlamaIndex | Public navigation emphasized document parsing/extraction, open-source local parsing, developer docs and pricing. | [LlamaIndex](https://www.llamaindex.ai/) |
| Langflow | Public page linked docs, use cases, release notes and downloads for a low-code builder. | [Langflow](https://www.langflow.org/) |
| Flowise | Public page prominently stated that Flowise is being sunset. | [Flowise](https://flowiseai.com/) |
| MCP | Official documentation exposed getting-started, specification, extensions and registry navigation. | [MCP](https://modelcontextprotocol.io/) |
| OpenAI Agents SDK | Public docs exposed concepts for agents, sandbox agents, tools, memory and quickstarts. | [Agents SDK](https://openai.github.io/openai-agents-python/) |
| Electron | Official framework page described a Chromium/Node desktop runtime, cross-platform apps, installer tooling and security updates. | [Electron](https://www.electronjs.org/) |
| Tauri | Official page described using existing frontend stacks, OS-native rendering, security and cross-platform targets. | [Tauri](https://tauri.app/) |
| Ollama | Public page described local and cloud access to open models and linked documentation. | [Ollama](https://ollama.com/) |
| LM Studio | Public page described local open-model agent work, coding, automation, computer control, voice transcription and llama.cpp under the runtime. | [LM Studio](https://lmstudio.ai/) |
| Hugging Face | Public hub exposed models, datasets, apps, docs, inference providers/endpoints, paid compute and access-control navigation. | [Hugging Face](https://huggingface.co/) |
| llama.cpp | Public repository describes local LLM inference in C/C++ and exposes code, docs, examples, security and community areas. | [llama.cpp](https://github.com/ggml-org/llama.cpp) |

### Design implications from the observed pages

- CODX should keep plans, permission boundaries, task state, and reviewable changes visible; Cursor, Claude Code, and agent-focused pages make these parts of the public product story.
- Keep model/runtime choice explicit and separate from product identity. Ollama, LM Studio and Hugging Face present model catalogs or local runtimes as distinct layers.
- Do not promise integrations or workflows merely because a competitor has a marketplace. Cline, n8n and MCP pages support discoverability patterns, but CODX needs actual per-tool grants, configuration, execution logs and revocation before an integration is listed as available.
- Treat account gates, 403s, redirects and unrendered client pages as access limits. The reported inspection is a public-site review, not a full dashboard usability study.
