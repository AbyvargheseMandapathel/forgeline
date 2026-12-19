# Security policy

## Supported versions

Only the latest release receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Include what you found, how to reproduce it, and the affected version. You can expect an acknowledgement within a few days and a fix or mitigation plan once the issue is confirmed. Reporters are credited in the release notes unless they prefer not to be.

## What is in scope

Forgeline runs locally and launches processes on your behalf, so the areas most worth a look are:

- **The local control server.** It listens on `127.0.0.1` only, on a random port, and requires a bearer token stored in `~/.forgeline/server.json`. Anything that lets another user, another origin or a web page call it without the token is a vulnerability.
- **Path handling.** File and diff operations are confined to a workspace with `safe_join`. Escapes through `..`, symlinks or junctions are in scope.
- **Command construction.** Agent launch lines and git/`gh` invocations are built from user input such as branch names and prompts. Injection through quoting is in scope.
- **The webview.** The app's content security policy and the Tauri capability list in `src-tauri/capabilities`.

## Good to know

- Everything runs on your machine. Forgeline sends no telemetry.
- The installers are not code-signed yet, so verify downloads against `SHA256SUMS.txt` on the release page.
- Agents you launch have the same access to your files as any program you run, inside their worktree or anywhere else. Forgeline isolates branches, not processes.
