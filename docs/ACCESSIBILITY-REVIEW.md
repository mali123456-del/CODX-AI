# CODX AI — Accessibility Review

**Date:** 2026-12-03
**Scope:** `apps/web/src` (App, main, styles.css, index.html, 5 pages, 11 components)
**Method:** Static code review of all component/CSS files. All color-contrast ratios were computed programmatically from the actual hex values in `styles.css` using the WCAG 2.x relative-luminance formula. No files were modified by the review itself.

> Status: **review complete; remediation pending.** This document records verified findings so they can be tracked in `docs/TECHNICAL-DEBT.md`. Critical items below should be fixed before any accessibility claim is made in release notes.

---

## Summary by severity

| Severity | Count | Headline items |
|---|---|---|
| Critical | 5 | Primary-button contrast 3.78:1; light-theme error/danger/success text 1.26–1.58:1; modal missing `role="dialog"` + focus management + Escape |
| Issue | ~20 | No skip link; unlabeled chat textarea; missing `<main>`/`<h1>` on some pages; no `aria-live` for streaming; no `prefers-reduced-motion`; radio-group keyboard pattern incomplete |
| Pass | — | Native interactive elements throughout, `:focus-visible` outlines (≥3:1), form labels via `htmlFor`/`id`, `alt="" aria-hidden` on images, `role="alert"`/`role="status"` usage, landmarks where present, viewport meta + 3 responsive breakpoints, dark-theme text contrast ≥6.4:1 |

---

## 1. Color contrast (computed from `styles.css`)

### Critical

| Finding | Ratio (needed) | Location |
|---|---|---|
| Primary buttons: `color: white` on `--accent-strong: #0b8dbd` (14px text) — affects every primary CTA ("Send", "Create", "Sign In", "+ New Project") | **3.78:1** (4.5:1) | `styles.css:353`, `styles.css:277` |
| Light-theme error text hardcoded pink: `.chat-error, .form-error { color: #ffb3b3 }` on light bg — errors effectively invisible in light mode | **1.53–1.58:1** (4.5:1) | `styles.css:340` |
| Light-theme `.btn-danger { color: #ffb3b3 }` on `.btn` bg `#eef3f9` | **1.52:1** (4.5:1) | `styles.css:354` vs `styles.css:350`, `styles.css:20` |
| Light-theme `.btn-success { color: #86efac }` on `#eef3f9` (used by "✓ Approve") | **1.26:1** (4.5:1) | `styles.css:355` |

### Issues

| Finding | Ratio (needed) | Location |
|---|---|---|
| Light `--warning: #d97706` on `--bg #f4f7fb` / `--bg-panel #eef3f9` ("⚠ No model selected") | 2.86–2.96:1 (4.5:1) | `styles.css:339`, `styles.css:279` |
| Light `--success: #16a34a` on white/panel | 2.95–3.30:1 (4.5:1) | `styles.css:428`, `styles.css:278` |
| Light `--accent: #0284c7` links/eyebrow (10–12px) on white/bg/panel | 3.67–4.10:1 (4.5:1) | `styles.css:399`, `styles.css:405`, `styles.css:412`, `styles.css:24` |
| Input/button borders fail WCAG 1.4.11 non-text contrast: dark `--border: #263248` on `#111827` → 1.38:1; light `#d0dbe8` on white → 1.40:1. Inputs are identified only by this border | 1.38–1.49:1 (3:1) | `styles.css:5`, `styles.css:21`, `styles.css:162`, `styles.css:361` |
| Dark `.btn-danger` border `#843838` on panel `#161f30` (label text passes at 9.70:1) | 2.05:1 (3:1) | `styles.css:354` |
| No `::placeholder` rule; Chrome default `#767676` on dark inputs ≈ 3.91–4.22:1 — confirm in-browser | ≈4.2:1 (4.5:1) | `styles.css` (absent) |
| Latent pairs in unused `.codx-*` CSS (zero TSX references — dead code, not rendered) | 4.38:1 marginal | `styles.css:66-266` |

### Passing pairs (verified)

- Dark `--text #e5ecf6` on `#0b0f17/#111827/#161f30` = 13.88–16.13:1; `--text-muted #93a3bd` = 6.45–7.50:1
- Dark link accent `#42d6ff` = 9.66–11.23:1; dark success/warning = 7.24–8.26:1; dark `.form-error` = 9.38–10.43:1
- Light text `#0f172a` = 16.00–16.61:1; light muted `#475569` = 6.79–7.58:1; light primary white on `#0369a1` = 5.93:1
- Focus outline: dark `#42d6ff` = 10.39:1, light `#0284c7` = 4.10:1 (both ≥3:1 for non-text)

**Note:** `data-theme` is applied to an inner div (`App.tsx:22`), not `:root`, so `html, body { background: var(--bg) }` stays dark in light mode — overscroll/scrollbar area renders dark-on-light. Cosmetic.

---

## 2. Keyboard navigation

| Status | Finding | Location |
|---|---|---|
| **issue** | No skip-to-content link (WCAG 2.4.1); nav repeats on all 5 pages | `TopBar.tsx:23-36` |
| pass | All interactive elements are native `<button>`/`<a>`/`<select>`/`<input>`/`<textarea>`; zero `tabIndex` overrides in the app | across `src` |
| **issue** | Modal backdrop `onClick={onClose}` is mouse-only dismissal (Cancel/Close buttons do provide keyboard exit — not a trap) | `ProjectsPage.tsx:30-31` |
| pass | No keyboard traps detected (no custom focus cycling, no `inert` background) | n/a |
| **issue** | `.sr-only` file input is in tab order but clipped to 1×1px — focus lands on an invisible control | `WorkspacePage.tsx:211-218`, `styles.css:316` |
| pass | Textarea Enter-to-send / Shift+Enter newline is keyboard-operable and documented in placeholder | `WorkspacePage.tsx:97-102`, `229` |
| pass | Rename flow: Enter saves, Escape cancels, `autoFocus` on open | `ConversationList.tsx:91-96` |

---

## 3. Accessible labels

| Status | Finding | Location |
|---|---|---|
| **issue** | Chat `<textarea>` has no `<label>`/`aria-label` — placeholder only | `WorkspacePage.tsx:226-235` |
| **issue** | Icon-only dismiss button `✕` in send-error box has no `aria-label`/`title` | `WorkspacePage.tsx:222` |
| pass | All other form inputs labeled via `htmlFor`/`id` (login, models, projects) or visually-hidden labels (search, rename) or `aria-label` (file input) | `LoginPage.tsx:69,84,98`, `ModelsPage.tsx:42,55`, `ProjectsPage.tsx:38,42,46`, `ConversationList.tsx:55,85`, `WorkspacePage.tsx:216` |
| pass | Icon-only buttons labeled: theme toggle, new conversation, rename/delete, modal close; selects carry `aria-label` | `TopBar.tsx:42`, `ConversationList.tsx:49,116,124`, `ProjectsPage.tsx:34`, `ProjectSelector.tsx:15`, `ModelSelector.tsx:33,47` |
| pass | All 3 `<img>` elements decorative and correctly marked `alt="" aria-hidden="true"` | `TopBar.tsx:18`, `LoginPage.tsx:46`, `WorkspacePage.tsx:172` |
| **issue** | Auth sign-in/sign-up tab state conveyed only via CSS class — no `aria-pressed`/`aria-selected` | `LoginPage.tsx:53,59` |
| note | Emoji glyphs (avatars, "📊 Usage", "⏳") announced by screen readers — state text is present alongside so no information is lost | `MessageThread.tsx:61`, `TaskTracePane.tsx:8,36` |

---

## 4. Focus states

| Status | Finding | Location |
|---|---|---|
| pass | `:focus-visible` outline (`2px solid var(--accent)`, offset 2px) on `button, input, select, textarea, a`; indicator contrast 4.10–10.39:1 (≥3:1) | `styles.css:57-64` |
| **issue (low)** | `.sidebar-item:focus-visible { outline: none }` with only a ~1.1:1 background change as replacement — mitigated because the element is a non-focusable `<div>` (rule never fires; inner button keeps the global outline) | `styles.css:304` |
| **critical** | Modal: focus is not moved into the dialog on open, not trapped, and not restored to the "+ New Project" trigger on close; background not inert | `ProjectsPage.tsx:29-57`, `ProjectsPage.tsx:145-150` |

---

## 5. Dialog / modal accessibility

The only modal in the app is `CreateProjectModal`.

| Status | Finding | Location |
|---|---|---|
| **critical** | No `role="dialog"`, no `aria-modal="true"`, no accessible name on the container | `ProjectsPage.tsx:30-31` |
| **critical** | No `Escape` handling (the only Escape listener in the app cancels conversation rename) | `ProjectsPage.tsx:29-57`, `ConversationList.tsx:95` |
| **critical** | No focus trap, no initial focus placement, no focus restoration; background content not `inert`/`aria-hidden` | `ProjectsPage.tsx:145-150` |
| pass | Modal error uses `role="alert"`; Cancel/Close buttons exist for keyboard exit | `ProjectsPage.tsx:50,34,52` |

---

## 6. Semantic structure

| Status | Finding | Location |
|---|---|---|
| **issue** | `WorkspacePage` has no `<h1>` — top heading is `<h2>` | `WorkspacePage.tsx:173`, `MessageThread.tsx:50` |
| **issue** | Heading skips h1→h3 on Projects (h1 → `.project-name` h3; `EmptyState` h3) and Models (h1 → h3 → h2) | `ProjectsPage.tsx:84,102`, `EmptyState.tsx:12`, `ModelsPage.tsx:126,134,161` |
| **issue** | Missing `<main>` landmark on Models and Projects pages (Dashboard and Workspace have it; Login has no landmarks) | `ModelsPage.tsx:124`, `ProjectsPage.tsx:82`, `LoginPage.tsx:43` |
| **issue** | Pane titles are not headings: "Agent Activity" `<div>`, "Conversations" `<span>`, brand `<span>` | `TaskTracePane.tsx:32`, `ConversationList.tsx:48`, `TopBar.tsx:19` |
| **issue** | `<ul>` with `list-style: none` loses list semantics in WebKit/VoiceOver — needs `role="list"` | `styles.css:417`, `DashboardPage.tsx:85,101,117` |
| pass | Landmarks present where checked: `<header>`, `<nav>`, `<main>` (Dashboard, Workspace), labeled `<aside>`, labeled `<section>`; Dashboard heading chain h1→h2 clean; tables use real `<th>` | `TopBar.tsx:16,23`, `DashboardPage.tsx:59,74`, `ConversationList.tsx:46`, `ModelsPage.tsx:141-143` |
| note | Repeated items (conversations, agent steps, messages) are plain `<div>` collections — no list semantics | `ConversationList.tsx:71-131`, `TaskTracePane.tsx:81-91`, `MessageThread.tsx:57-87` |

---

## 7. ARIA usage

| Status | Finding | Location |
|---|---|---|
| pass | 27 `aria-*`/`role` occurrences, mostly correct: `role="status"` + `aria-label` on spinner, `role="alert"` on all 6 error regions, `aria-current` on nav, `aria-checked` on mode radios, `aria-hidden` on decorative cursor/logos | `LoadingSpinner.tsx:3`, error regions in `LoginPage:112`, `ModelsPage:74`, `ProjectsPage:50`, `ConversationList:66`, `WorkspacePage:210,220`, `MessageThread.tsx:99` |
| **issue** | `aria-label` on generic `<div class="chat-attachments">` — generic role prohibits author naming; label ignored by AT | `WorkspacePage.tsx:202` |
| **issue** | `role="radiogroup"`/`role="radio"` buttons are each individually tabbable — no roving `tabIndex`, no Arrow-key navigation per APG | `ModeSelector.tsx:14-27` |
| **issue** | No `aria-live` anywhere: streaming assistant tokens and new messages are never announced (only errors are) | `MessageThread.tsx:89-103`, `WorkspacePage.tsx:258-262` |
| **issue** | Bare spinners without `role="status"`/label in 5 places (contrast with correctly-implemented `LoadingSpinner.tsx:3`) | `App.tsx:13`, `ConversationList.tsx:69`, `TaskTracePane.tsx:19`, `ProjectSelector.tsx:8`, `ModelSelector.tsx:15` |

---

## 8. Responsive behavior

| Status | Finding | Location |
|---|---|---|
| pass | Viewport meta + `lang="en"` + theme-color present | `index.html:2,5,6` |
| pass | Three breakpoints: 1100px (legacy grid), 1050px (workspace 3→2 cols), 700px (topbar wrap, stack columns, 4→2 metrics) | `styles.css:254,436,440` |
| **issue (minor)** | Horizontal-overflow window: `.models-layout` intrinsic min ≈706px but collapse breakpoint is 700px → viewport widths 701–705px overflow slightly | `styles.css:375,364,451` |
| pass | No fixed pixel widths that hard-break small screens: `min()` caps on page/modal/auth cards, `body { min-width: 320px }`; workspace grid collapses correctly at 1050px/700px | `styles.css:283,364,387,390,297,437,445` |
| note | Dashboard metrics stay 4-across until 700px — heavy wrapping but no breakage (`minmax(0,1fr)`) | `styles.css:407,454` |

---

## 9. Motion

| Status | Finding | Location |
|---|---|---|
| **issue** | No `prefers-reduced-motion` handling anywhere | absent from `styles.css` |
| **issue** | Infinite spinner animation runs regardless of motion preference | `styles.css:430,434` |
| **issue** | `scrollIntoView({ behavior: 'smooth' })` on every message/streaming update runs even when `prefers-reduced-motion: reduce` | `MessageThread.tsx:43` |
| pass | No other CSS `transition`/`transform` animations exist — no additional motion to gate | `styles.css` |

---

## 10. Cross-cutting notes

- **Dead CSS:** `styles.css:66-266` (`.codx-*` family) has zero references in any TSX file. Its contrast pairs are latent only. Recommend deleting or wiring up.
- **Unstyled classes:** many classes used in TSX have no rules in `styles.css` (`.mode-btn`, `.message-avatar`, `.diff-viewer`, `.error-boundary`, `.chat-attachment-chip`, `.auth-form`, `.model-selector*`, `.empty-title`, `.streaming-indicator`, `.citation-badge`, `.risk-*`, …) — affected elements fall back to UA defaults. (`DiffViewer.tsx` is never imported — dead component.)

---

## Recommended remediation order

1. **Critical contrast fixes** in light theme: error/danger/success text colors and primary-button background (`styles.css:340,353-355`, `--accent-strong`).
2. **Modal accessibility:** `role="dialog"`, `aria-modal`, accessible name, Escape handling, focus move/trap/restore (`ProjectsPage.tsx:29-57`).
3. **Labels:** chat textarea `aria-label`, `✕` dismiss button `aria-label`, auth tab `aria-pressed`.
4. **Structure:** `<h1>` on Workspace, fix h1→h3 skips, `<main>` on Models/Projects, `role="list"` on `list-style:none` lists.
5. **Announcements:** `aria-live="polite"` region for streaming messages; `role="status"` on bare spinners.
6. **Motion:** `@media (prefers-reduced-motion: reduce)` to disable spinner animation and smooth scrolling.
7. **Minor:** skip-to-content link, radio-group roving tabindex, 701–705px overflow window, placeholder color rule.

*All ratios above were computed from the actual hex values in `styles.css`; the placeholder figure assumes Chrome's default `#767676` and should be confirmed in-browser since no `::placeholder` rule exists.*
