<p align="center">
  <img src="icon.svg" width="96" alt="Forgeline logo" />
</p>

<h1 align="center">Forgeline</h1>

<p align="center"><b>Parallel coding agents, one worktree each.</b><br/>
A Windows-native workspace for running Claude Code, Codex, Gemini, OpenCode, Aider and friends side by side.</p>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-orange" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11-blue" />
  <img alt="Built with" src="https://img.shields.io/badge/Rust-Tauri%202-informational" />
</p>

> An independent Windows implementation inspired by the [Paradev](https://github.com/ParadevAI/Paradev) desktop app. Not affiliated with it. See [NOTICE](NOTICE).

Forgeline gives every task its own isolated **git worktree**, terminal and agent. You can keep several agents working at once, watch their status, review what each one changed, and ship the result as a pull request without leaving the window.

## Screenshots

<p align="center">
  <img src="docs/screenshots/workspace.png" alt="A workspace with a terminal, a live diff and the changes panel; the sidebar shows each agent's status" />
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/diff.png" alt="Diff review with per-hunk staging" /><br/><sub><b>Diff review</b> with hunk and line staging</sub></td>
    <td width="50%"><img src="docs/screenshots/pull-request.png" alt="Pull request panel with checks and merge options" /><br/><sub><b>Pull requests</b>: checks, comments, merge</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/new-workspace.png" alt="New workspace dialog" /><br/><sub><b>New workspace</b>: branch, agent and task prompt</sub></td>
    <td width="50%"><img src="docs/screenshots/palette.png" alt="Command palette" /><br/><sub><b>Command palette</b> and remappable shortcuts</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/settings.png" width="50%" alt="Appearance settings with six themes and accent colours" /><br/><sub><b>Themes</b>: six built-in themes and accent colours</sub></td>
  </tr>
</table>

<sub>Screenshots use a sample project. The pull request shown was created against a stubbed <code>gh</code>, so its checks and numbers are demo data.</sub>

## Features

**Workspaces**
- Projects hold many workspaces. Each workspace is a real `git worktree` on its own branch, created from any base branch or from an existing branch.
- Optional `.env` copying, plus `setup` and `teardown` scripts from `.forgeline/config.json` (`.paradev/` and `.superset/` configs are read as fallbacks).
- Archive, restore and delete with confirmation. Worktrees are removed cleanly.

**Terminals and agents**
- ConPTY terminals (PowerShell 7, Windows PowerShell, Command Prompt, Git Bash and WSL are auto-detected) rendered with xterm.js and WebGL, with search, links and Unicode 11.
- Built-in presets for Claude Code, Codex, OpenCode, Gemini CLI, Cursor Agent, Amp, GitHub Copilot and Aider. Add your own with custom commands, arguments and prompt mode.
- Start a workspace with a task prompt. Long or multi-line prompts are pasted with bracketed paste so they arrive intact.
- Live agent status (idle, working, needs attention, ready for review, exited). Claude Code and Codex report through hooks. Other agents use an output-activity heuristic.
- Desktop notifications, sound and a tray icon when an agent needs you.

**Layout**
- Tabs per workspace, each holding a resizable split tree of terminals, diffs, files and browser panes. Layouts persist across restarts. Zoom, split right/down, navigate between panes.

**Review and git**
- Changes panel with staged and unstaged lists, a branch-wide "vs base" view, commit, pull and push.
- Diff viewer with unified and split modes, word-level highlights, **hunk staging and line-level staging**, hunk and line discard, and inline review comments you can send back to an agent.
- Commit history, file browser, fuzzy file search, text search (`git grep`) and a CodeMirror editor.

**Pull requests** (via the [GitHub CLI](https://cli.github.com/))
- Create (including drafts), view checks, comments and reviews, mark ready, merge (squash, merge, rebase, auto-merge), close.
- "Send comments to agent" and "Ask agent to fix CI" hand the context to the running agent.

**Everything else**
- Command palette, quick-open, remappable shortcuts, six themes with accent colours and UI scale.
- Port detection per workspace, with per-workspace CPU and memory use.
- Built-in browser pane for previewing dev servers.
- Cron-style automations that create a workspace and start an agent on a schedule.
- Keep running in the tray, launch at login, single instance, window-state restore.
- A `forgeline` CLI for hooks, status and workspace management.

## Install

Download the installer from the [Releases](../../releases) page:

- `Forgeline_<version>_x64-setup.exe` (per-user, no admin rights needed)
- `Forgeline_<version>_x64_en-US.msi`

Requirements: Windows 10 or 11, [Git](https://git-scm.com/download/win), and the WebView2 runtime (included with Windows 11; the installer fetches it on Windows 10). Install the [GitHub CLI](https://cli.github.com/) for the PR features, plus whichever agent CLIs you use.

## Build from source

Prerequisites: [Rust](https://rustup.rs/) (stable, MSVC toolchain), [Node.js](https://nodejs.org/) 20 or newer, and the Visual Studio Build Tools with the C++ workload.

```powershell
npm install
npm --prefix ui install

npm run dev      # run the app with hot reload
npm test         # cargo test --workspace and the UI unit tests
npm run build    # release build; installers land in target/release/bundle
```

`npm run build` first builds the `forgeline` CLI and bundles it as a sidecar, so `forgeline.exe` is installed next to the app and agent hooks can find it.

## Continuous integration and releases

- `.github/workflows/ci.yml` runs on every push to `main` and on pull requests: UI tests, a type-check and build of the UI, then `cargo test --workspace` on Windows.
- `.github/workflows/release.yml` builds the NSIS and MSI installers. Bump the version in `src-tauri/tauri.conf.json` (and `Cargo.toml`), then push a tag such as `v0.1.0`. The workflow checks that the tag matches the app version, builds, and attaches the installers plus `SHA256SUMS.txt` to a **draft** GitHub Release for you to review and publish. It can also be started by hand from the Actions tab; that run only uploads workflow artifacts.
- The installers are not code-signed, so Windows SmartScreen will warn on first run.

## Architecture

```
┌──────────────── ui (React + TypeScript + Vite) ─────────────────┐
│ Zustand stores · xterm.js · CodeMirror 6 · typed IPC (ipc.ts)   │
└───────────────┬───────────────────────────────▲─────────────────┘
        invoke  │                               │ events + raw byte channels
┌───────────────▼───────────────────────────────┴─────────────────┐
│ src-tauri  (Tauri 2 shell: ~100 async commands, services, tray) │
└──┬────────┬─────────┬──────────┬──────────┬─────────────────────┘
   │        │         │          │          │
 fl-git   fl-pty   fl-store   fl-agent   fl-core
 git/gh   ConPTY   SQLite     presets,   models,
 worktree manager  (rusqlite) status,    settings,
 diff     + ring              hooks,     errors
 staging                      control
                              server,
                              scheduler
                                  ▲
                          fl-cli (`forgeline`)
```

| Crate | Responsibility |
| --- | --- |
| `fl-core` | Shared models, settings and the serializable error type |
| `fl-git` | Worktrees, status, diff parsing, partial-hunk patch building, branches, files, `gh` wrapper |
| `fl-pty` | ConPTY sessions, 2 MB replay ring, coalesced output, process-tree helpers |
| `fl-store` | SQLite persistence with versioned migrations |
| `fl-agent` | Agent presets, status hub, Claude/Codex hook wiring, local control server, cron scheduler |
| `fl-cli` | The `forgeline` command-line tool |
| `src-tauri` | Application shell, IPC commands, background services |
| `ui` | The interface |

Design notes:
- Git and GitHub run through the `git` and `gh` CLIs with no console windows and prompts disabled, so behaviour matches what you see in a terminal.
- Terminal output travels over per-terminal binary channels. A new view atomically snapshots the replay ring and subscribes, so reloads and reattaches never lose or duplicate output.
- Agents report status through a loopback-only control server (random port, bearer token, `~/.forgeline/server.json`). Terminals receive `FORGELINE_PANE_ID`, `FORGELINE_WORKSPACE_ID`, `FORGELINE_WORKSPACE_NAME`, `FORGELINE_WORKSPACE_PATH`, `FORGELINE_ROOT_PATH`, `FORGELINE_BRANCH`, `FORGELINE_HOOK_URL` and `FORGELINE_TOKEN`.

## Project configuration

Add `.forgeline/config.json` to a repository:

```json
{
  "setup": ["npm install"],
  "run": ["npm run dev"],
  "teardown": []
}
```

`setup` runs when a workspace is created and `teardown` before it is deleted. `run` is listed in the project settings but there is no run button yet. Put personal overrides in `.forgeline/config.local.json`.

## CLI

```powershell
forgeline status
forgeline projects list
forgeline workspaces create --project <id> --name "fix login"
forgeline hook claude Stop      # used by agent hooks; never fails loudly
```

## Data and privacy

Everything stays on your machine. State lives in `%APPDATA%\com.forgeline.windows` (SQLite database and generated hook settings), and new worktrees go to `~/.forgeline/worktrees`. If you used an earlier build under its previous name, the database is imported on first launch and existing worktrees stay where they are. The control server listens on `127.0.0.1` only.

## Status

Early release (0.1). Verified so far:
- Rust unit and integration tests, including a real ConPTY session, a full worktree/stage/commit flow and the cron parser.
- UI unit tests, and manual end-to-end runs of terminals, agent launch, hook-driven status, worktree creation, commit, diff review with hunk and line staging, and the PR flow (create, status, comments, merge) against a stubbed `gh`.

Not yet exercised end to end: the browser pane, tray and notifications, scheduled automations, and PR actions against the real GitHub service. Expect rough edges and please open issues.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup and guidelines, follow the [code of conduct](CODE_OF_CONDUCT.md), and report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). By contributing you agree that your work is licensed under the AGPL-3.0-or-later.

## License

Copyright © Forgeline contributors. Licensed under the [GNU Affero General Public License v3.0 or later](LICENSE).
