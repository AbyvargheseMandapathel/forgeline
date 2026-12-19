# Forgeline

A Windows-native workspace for running coding agents side by side. Create an isolated git worktree per task, launch Claude Code, Codex, Gemini, OpenCode, Aider or a plain shell in it, then review diffs, stage hunks and open PRs from the same window.

> An independent Windows implementation inspired by the [Paradev](https://github.com/ParadevAI/Paradev) desktop app. Not affiliated with it.

## Architecture
- `crates/fl-core` shared models, settings, errors
- `crates/fl-git` git/gh wrapper: worktrees, status, diff, partial hunk staging, PRs
- `crates/fl-pty` ConPTY manager (replay ring, coalesced output)
- `crates/fl-store` SQLite persistence
- `crates/fl-agent` presets, status hub, hook settings, control server, cron scheduler
- `crates/fl-cli` the `forgeline` CLI (hooks, status, workspace commands)
- `src-tauri` Tauri 2 shell wiring services to ~100 IPC commands
- `ui` React + TypeScript + Vite + Zustand, xterm.js, CodeMirror 6

## Develop
```
npm install
npm --prefix ui install
npm run dev
npm test
```
## Build
`npm run build` (installers in `target/release/bundle`). Keep `forgeline.exe` next to the app so agent hooks can find it.

Status: backend tests pass; UI tests pass; app boots and the control server answers `forgeline status`. Interactive UI flows have not been manually exercised yet.

## License
GNU Affero General Public License v3.0 or later — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
