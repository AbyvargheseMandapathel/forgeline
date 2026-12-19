use crate::state::AppState;
use fl_agent::{hooks, presets};
use fl_core::{new_id, AgentPreset, Error, Result, TerminalInfo, Workspace};
use fl_pty::SpawnOptions;
use serde::Deserialize;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpawnReq {
    pub workspace_id: String,
    pub title: Option<String>,
    pub shell_id: Option<String>,
    pub agent_id: Option<String>,
    pub prompt: Option<String>,
    /// Raw text typed into the shell after it starts (`\r` separates lines).
    pub command: Option<String>,
    pub cols: Option<u16>,
    pub rows: Option<u16>,
}

fn find_preset(state: &AppState, id: &str) -> Result<AgentPreset> {
    state.store.presets()?.into_iter().find(|p| p.id == id).ok_or_else(|| Error::NotFound(format!("agent preset '{id}'")))
}

fn env_for(state: &AppState, ws: &Workspace, pane_id: &str, preset: Option<&AgentPreset>) -> Vec<(String, String)> {
    let project_path = state.store.project(&ws.project_id).map(|p| p.path).unwrap_or_else(|_| ws.path.clone());
    let sep = if cfg!(windows) { ";" } else { ":" };
    let path = format!("{}{}{}", state.paths.bin_dir.display(), sep, std::env::var("PATH").unwrap_or_default());
    let mut env = vec![
        ("PATH".into(), path),
        ("FORGELINE_PANE_ID".into(), pane_id.into()),
        ("FORGELINE_WORKSPACE_ID".into(), ws.id.clone()),
        ("FORGELINE_WORKSPACE_NAME".into(), ws.name.clone()),
        ("FORGELINE_WORKSPACE_PATH".into(), ws.path.clone()),
        ("FORGELINE_ROOT_PATH".into(), project_path),
        ("FORGELINE_BRANCH".into(), ws.branch.clone()),
        ("FORGELINE_HOOK_URL".into(), format!("http://127.0.0.1:{}", state.control.port)),
        ("FORGELINE_TOKEN".into(), state.control.token.clone()),
    ];
    if let Some(p) = preset {
        env.extend(p.env.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    env
}

pub fn spawn(state: &AppState, req: SpawnReq) -> Result<TerminalInfo> {
    let ws = state.store.workspace(&req.workspace_id)?;
    let settings = state.store.settings()?;
    let shell_id = req.shell_id.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| settings.default_shell.clone());
    let shell = fl_pty::shells::resolve(&shell_id).ok_or_else(|| Error::Pty(format!("shell '{shell_id}' is not available")))?;
    let pane_id = new_id();

    let mut title = req.title.clone().unwrap_or_else(|| shell.name.clone());
    let mut initial = req.command.clone();
    let mut deferred: Option<String> = None;
    let preset = match req.agent_id.as_deref().filter(|s| !s.is_empty()) {
        Some(id) => Some(find_preset(state, id)?),
        None => None,
    };
    if let Some(p) = &preset {
        let hook_args = hooks::hook_args(p, &state.hook_paths(), &shell.id);
        let launch = presets::build_launch(p, req.prompt.as_deref(), &presets::LaunchCtx { shell_id: &shell.id, hook_args: &hook_args });
        initial = Some(launch.command);
        deferred = launch.deferred_prompt;
        if req.title.is_none() {
            title = p.name.clone();
        }
    }

    let env = env_for(state, &ws, &pane_id, preset.as_ref());
    let info = state.pty.spawn(SpawnOptions {
        id: pane_id.clone(),
        workspace_id: ws.id.clone(),
        title,
        shell_id: shell.id.clone(),
        cwd: ws.path.clone(),
        env,
        cols: req.cols.unwrap_or(120),
        rows: req.rows.unwrap_or(32),
        initial_input: initial,
        agent_id: preset.as_ref().map(|p| p.id.clone()),
    })?;
    state.hub.register(&pane_id, &ws.id, preset.as_ref().map(|p| p.id.clone()), preset.as_ref().map(|p| p.hook != fl_core::HookKind::None).unwrap_or(false));

    if let Some(prompt) = deferred {
        paste_when_booted(state.pty.clone(), pane_id, prompt);
    }
    Ok(info)
}

/// Types `prompt` into an agent once its UI has settled (output stopped growing).
fn paste_when_booted(pty: std::sync::Arc<fl_pty::PtyManager>, id: String, prompt: String) {
    std::thread::spawn(move || {
        let start = Instant::now();
        let (mut last_len, mut stable_since) = (0usize, Instant::now());
        loop {
            std::thread::sleep(Duration::from_millis(300));
            if pty.info(&id).map(|i| !i.alive).unwrap_or(true) || start.elapsed() > Duration::from_secs(40) {
                return;
            }
            let len = pty.output_len(&id);
            if len != last_len {
                last_len = len;
                stable_since = Instant::now();
            }
            if start.elapsed() > Duration::from_millis(3000) && stable_since.elapsed() > Duration::from_millis(1500) {
                break;
            }
        }
        let payload = format!("\x1b[200~{}\x1b[201~", prompt.replace("\r\n", "\n"));
        let _ = pty.write(&id, payload.as_bytes());
        std::thread::sleep(Duration::from_millis(250));
        let _ = pty.write(&id, b"\r");
    });
}

pub fn kill(state: &AppState, id: &str) -> Result<()> {
    state.sink.detach(id);
    state.hub.unregister(id);
    state.pty.kill(id)
}

pub fn kill_workspace(state: &AppState, workspace_id: &str) {
    for t in state.pty.list().into_iter().filter(|t| t.workspace_id == workspace_id) {
        let _ = kill(state, &t.id);
    }
}
