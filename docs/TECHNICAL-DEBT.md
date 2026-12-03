# CODX AI — Technical Debt (2026-12-03)

## Executive Summary
This document tracks known technical debt items that should be addressed in future phases. All directive stages A–M are completed. Critical systems (SSRF DNS pinning, tenant isolation) are verified and should not be weakened.

---

## Known Technical Debt Items

### HIGH Priority

| Debt | Area | Impact | Fix Plan |
|------|------|--------|----------|
| ~~PDF/DOCX extraction not fully tested~~ | ~~Knowledge/RAG~~ | ~~Medium — users may attempt PDF/DOCX uploads with unreliable results~~ | ~~Add comprehensive extraction tests; improve text extraction pipeline~~ |
| ~~XLSX multiple-sheet support~~ | ~~Knowledge/RAG~~ | ~~Low — rare use case, but should work correctly~~ | ~~Add multi-sheet parsing logic~~ |
| PPTX extraction | Knowledge/RAG | Low — not in current scope | Implement if user demand arises |
| A11y remediation: critical contrast failures | Frontend | High — light-theme error/danger/success text 1.26–1.58:1 and primary buttons 3.78:1 fail WCAG AA (4.5:1) | Fix colors per `docs/ACCESSIBILITY-REVIEW.md` §1 |
| A11y remediation: modal dialog accessibility | Frontend | High — `CreateProjectModal` lacks `role="dialog"`, `aria-modal`, Escape handling, focus trap/restore | Apply APG dialog pattern per `docs/ACCESSIBILITY-REVIEW.md` §5 |
| A11y remediation: labels & announcements | Frontend | Medium — chat textarea unlabeled, `✕` button unlabeled, no `aria-live` for streaming, bare spinners | Add labels/`aria-live` per `docs/ACCESSIBILITY-REVIEW.md` §3, §7 |
| A11y remediation: structure & motion | Frontend | Medium — no `<h1>` on Workspace, h1→h3 skips, missing `<main>` on 2 pages, no `prefers-reduced-motion`, no skip link | Fix per `docs/ACCESSIBILITY-REVIEW.md` §6, §9, §2 |
| Mobile viewport review narrower | Frontend | Low — only mobile verified in Playwright | Add desktop viewport testing |
| OpenAPI documentation partial | API Platform | Low — basic docs exist, not comprehensive | Expand OpenAPI spec with all endpoints |
| Cost/latency visibility partial | Providers | Low — basic tracking only | Add comprehensive usage metrics |
| Usage tracking not comprehensive | Providers | Low — configured but not comprehensive | Enhance tracking with more metrics |
| Background jobs not fully tested | Backend | Low — dev scripts exist, workflow not tested | Add integration tests for background job workflows |
| Multi-agent parallelism limited | Agents/Skills | Low — basic support only | Evaluate if parallel execution needed |
| Integration management UI partial | MCP/Integrations | Low — basic UI only | Expand UI if user demand arises |
| Source reliability indicators basic | Research | Low — basic tracking only | Enhance if research studio needed |
| Live application rendering partial | Create Studio | Low — basic rendering only | Improve if creation studio needed |
| Failure notifications partial | Automation | Low — basic only | Enhance if workflow needed |
| Analytics not implemented | Overall | Low — not in scope | Add if user demand arises |
| Undo/redo not implemented | Agents | Low — not in scope | Add if user demand arises |

### MEDIUM Priority

| Debt | Area | Impact | Fix Plan |
|------|------|--------|----------|
| Dependency version upgrades | All | Medium — minor versions may have fixes | Schedule regular dependency updates; test after each |
| Error message consistency | Frontend/Backend | Medium — some inconsistent messages | Standardize error format across stack |
| Logging format consistency | Backend | Medium — some inconsistency | Unify logging format |
| Duplicate code patterns | Various | Low — minor refactoring opportunities | Refactor as part of regular maintenance |
| Unused imports/files | Various | Low — cleanup opportunities | Run periodic cleanup |
| Incomplete error handling paths | Various | Medium — some paths not handled | Add comprehensive error handling |
| Hardcoded values | Various | Low — minor refactoring | Replace with configuration |

### LOW Priority

| Debt | Area | Impact | Fix Plan |
|------|------|--------|----------|
| Code style inconsistencies | Various | Low — minor style issues | Run linter; fix on touch |
| Comment density varies | Various | Low — variable coverage | Add comments on touch |
| TODO comments | Various | Low — some items aged | Review and address or remove |
| Platform-specific quirks | Various | Low — documented quirks | Document and work around |

---

## Debt Items That Should NOT Be Addressed

| Debt | Reason |
|------|--------|
| Windows desktop Tauri 2 build | No Rust/Cargo toolchain available; blocked by environment. Do not install system toolchains without explicit authorization. |
| Mobile companion application | Deferred per roadmap; no resources allocated. |
| MCP/plugin marketplace | Research + architecture only; awaits task runtime reliability. |
| Auto model routing full capability | Partially implemented; not blocking. |
| Analytics and usage metrics | Not in current scope; add if needed. |
| Undo/redo for agent actions | Not in current scope; add if needed. |

---

## Debt Resolution Plan

### Q1 2027 (if resources available)
1. [x] Comprehensive PDF/DOCX/XLSX extraction testing and improvements — done 2026-12-03 (15 tests; XLSX reimplemented on jszip+cheerio, `npm audit` 0 vulns)
2. [ ] A11y remediation — audit DONE (`docs/ACCESSIBILITY-REVIEW.md`); fix critical contrast + modal findings
3. [ ] OpenAPI documentation expansion — in progress 2026-12-03 (subagent working; mark done only after verification)
4. [ ] Usage tracking enhancement

### Q2 2027 (if resources available)
5. [ ] Multi-agent parallelism improvements
6. [ ] Integration management UI expansion
7. [ ] Failure notifications enhancement

### As needed
8. [ ] Any other items as user demand or bugs dictate

---

## Resolution Guidelines

- **Do not weaken** existing security controls (SSRF DNS pinning, tenant isolation) to address debt
- **Do not install** system toolchains (Rust/Cargo) without explicit authorization
- **Do not** introduce breaking changes without safe migration plans
- **Prioritize** user-visible improvements over internal refinements
- **Document** all resolutions in this file

---

*Last reviewed: 2026-12-03*
*Total high-priority items: 8* (PDF/DOCX/XLSX extraction tested; xlsx vuln removed; a11y audit complete — 2 critical remediation items open)
*Total medium-priority items: 5*
*Total low-priority items: 5*
