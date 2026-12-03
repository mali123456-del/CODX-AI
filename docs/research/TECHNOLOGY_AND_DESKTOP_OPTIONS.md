# Technology and desktop options — 2026-11-30

## Existing facts

The repository uses TypeScript workspaces, React 19, Vite, Express, Drizzle, PostgreSQL and a local `node:sqlite` store. Reinspection found only `apps/api` and `apps/web`; no desktop source directory, `Cargo.toml`, Tauri config or Electron package is present. Node/npm are present, but Rust/Cargo, MSVC `cl`, `vswhere`, WiX, Inno Setup and NSIS compiler commands are not available on PATH. An Edge WebView installation path exists but has not been validated by a native build. RAM inventory is unavailable and G: has about 77.8 GB free. No native build can be claimed. The current Node executable is 26.13.1, and direct `os.userInfo()` throws `ERR_SYSTEM_ERROR` / `uv_os_get_passwd ENOMEM` in this environment.

## Recommendation

1. Keep the TypeScript web/API monorepo. Fix typecheck/build and establish test coverage before migrations or framework changes.
2. Keep hosted provider APIs optional and BYOK; never assume consumer subscriptions grant API access. Candidate model IDs must remain disabled until discovery confirms them.
3. **Selected direction for the planned desktop client: Tauri 2, gated on a real Windows build and sidecar/IPC design review.** The existing React frontend can be reused, and Tauri uses the installed Windows WebView instead of shipping another full Chromium runtime. The current machine report does not reliably confirm RAM/CPU, so hardware-fit assumptions are not used as the deciding evidence. Tauri still needs Rust/Cargo, MSVC build tools and a secure local API sidecar/data-path design; none are present or verified here. Electron remains a fallback if packaging the Node API as a Tauri sidecar proves impractical, with a larger runtime and renderer/IPC security work. This is an architecture selection for future implementation, not a completed or build-verified desktop app.
4. Node-based local API and SQLite are a lightweight developer path. PostgreSQL remains an optional production target. Do not require Docker, GPU, or local model runtimes for basic product use.
5. Isolate command execution in a separately constrained runner before allowing general shell use. Current allowlist and approval controls are useful, but not equivalent to OS-level sandboxing.

## Risks and constraints

- Express runtime/types are now aligned at Express 4.22.3, `@types/express` 4.17.25 and core types 4.19.9. Workspace typecheck passes.
- Unit/integration tests cover selected API tenant boundaries and agent approval, but full file operations and browser workflows still lack evidence.
- Tauri compilation requires Rust toolchain and Windows build prerequisites not verified here.
- Live model discovery may incur usage/billing and requires user-provided credentials; it was not attempted.
- A fixed in-process API is not sufficient for durable long-running jobs, concurrent workers or safe arbitrary code execution.
