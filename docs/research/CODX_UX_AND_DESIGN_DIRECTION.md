# CODX UX and design direction — 2026-11-30

## Recommended product posture

Make CODX a calm, project-centered engineering workspace. The user should always understand which project and model are active, what the agent intends to do, what it has actually done, and what still needs approval.

## Original direction

- Use a restrained graphite base with the new cyan/violet CODX vector mark and semantic colors reserved for status and risk. Existing source supports a light theme; contrast and rendering still need browser review. See `../CODX_BRAND.md`.
- Use a compact left navigation for workspace, recent chats, projects and agents. Keep model, mode and project context near the composer. Make the right task/context panel collapsible.
- Represent agent work as a readable timeline: plan → tool request → approval → result → diff/test evidence. Show pending, running, paused, failed and complete as distinct states.
- Keep source citations adjacent to claims in Research; show file path and line context in Code. Do not blend generated content with evidence.
- Build keyboard navigation, focus indicators, responsive collapse, loading/error/empty states, and accessible confirmation dialogs into shared components.
- Avoid mimicking competitors' logos, iconography, typography or exact geometry. CODX should use an original monogram/abstract code-path mark and its own component vocabulary.

## Evidence-derived patterns

Official materials for ChatGPT Deep Research describe user-steerable plans and cited synthesis; Gemini documents projects, files, skills and task scheduling; GitHub Copilot documents steerable sessions and reviewable PRs; n8n exposes execution history and retries. These support CODX design patterns of visible provenance, steerability and review. They do not justify adding every consumer feature to the first release.

## Phase 3 UI implementation checkpoint

The November 30 baseline passes web typecheck and production build. The prior stylesheet used `.codx-*` selectors while React pages use `.topbar`, `.workspace-body`, `.chat-pane`, `.auth-*`, `.project-*` and related classes; primary views therefore lacked their intended layout styling. Added styles for page/component selectors, responsive breakpoints, focus-visible controls, task states, and the CODX mark in login, navigation and the chat welcome state. Added keyboard activation to conversation rows.

Added a Command Center backed by authenticated API data: recent conversations/projects, pending approvals, enabled model count, configured providers, database dialect and API health. Dashboard actions link to existing routes; no synthetic activity or usage totals are displayed.

**Status: IMPLEMENTED BUT NOT VERIFIED visually.** Playwright configuration and Chromium are unavailable; no screenshot, browser accessibility scan, real viewport test, or console/network capture has been produced.
