# Contributing to Forgeline

Thanks for helping out. Forgeline is a Windows app built with Rust (Tauri 2) and React + TypeScript.

## Getting set up

Prerequisites: Rust (stable, MSVC), Node.js 20+, Git, and the Visual Studio Build Tools with the C++ workload. Install the [GitHub CLI](https://cli.github.com/) if you want to work on the PR features.

```powershell
npm install
npm --prefix ui install
npm run dev      # run the app with hot reload
npm test         # cargo test --workspace and the UI unit tests
```

See the [README](README.md#architecture) for how the crates fit together. In short: `crates/fl-*` hold the logic (git, ConPTY, storage, agent status), `src-tauri` wires it to the UI, and `ui` is the interface.

## Before you open a pull request

1. Keep changes focused. One fix or feature per PR is easier to review.
2. Add or update tests where it makes sense. Rust tests live next to the code or in `crates/*/tests`; UI tests are `*.test.ts` files beside the module.
3. Run everything locally:
   ```powershell
   npm --prefix ui run build   # type-checks, then builds the UI
   npm test
   ```
4. If you changed anything visual, include a screenshot in the PR.
5. Note in the PR how you tested it, and on what version of Windows.

## Guidelines

- **Git and GitHub go through the CLIs.** Use the helpers in `fl-git` (they hide console windows and disable prompts) rather than spawning `git` directly.
- **Commands must not block the UI.** Tauri commands are `async` and run their work through `commands::blocking`.
- **Errors are structured.** Return `fl_core::Error` so the UI gets a `{ code, message }` it can show.
- **No new runtime dependencies without a reason.** Mention why in the PR.
- Match the surrounding style. The UI uses plain CSS with theme tokens, Zustand stores and a typed IPC layer in `ui/src/lib/ipc.ts`.

## Reporting bugs and ideas

Use the issue templates. For bugs, include your Windows version, Forgeline version (Settings, About), and steps to reproduce. For anything security related, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Licensing

Forgeline is licensed under the [AGPL-3.0-or-later](LICENSE). By submitting a contribution you agree that it is licensed under the same terms. Do not copy code from projects whose licenses are incompatible with the AGPL, and note that upstream Paradev code is not part of this project (see [NOTICE](NOTICE)).
