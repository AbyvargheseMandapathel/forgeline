use crate::services::terminals::{self, SpawnReq};
use crate::state::AppState;
use fl_core::*;
use fl_git::{branches, names, repo, worktree};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

const PALETTE: &[&str] = &["#ff7a2f", "#f472b6", "#34d399", "#fbbf24", "#60a5fa", "#fb7185", "#a78bfa", "#2dd4bf", "#fb923c", "#4ade80"];

fn project_color(seed: &str) -> String {
    let h = seed.bytes().fold(7u32, |a, b| a.wrapping_mul(31).wrapping_add(b as u32));
    PALETTE[(h as usize) % PALETTE.len()].to_string()
}

fn norm(p: &str) -> String {
    p.replace('\\', "/").trim_end_matches('/').to_string()
}

// ---------------------------------------------------------------- projects

pub fn add_project(state: &AppState, path: &str) -> Result<Project> {
    let info = repo::info(Path::new(path))?;
    // A linked worktree resolves to its main repository so projects never duplicate.
    let root = norm(&repo::main_worktree_root(&info.root).unwrap_or(info.root.clone()));
    if let Some(p) = state.store.project_by_path(&root)? {
        return Ok(p);
    }
    let main_info = repo::info(Path::new(&root))?;
    let project = Project {
        id: new_id(),
        name: main_info.name.clone(),
        path: root.clone(),
        color: project_color(&main_info.name),
        default_branch: main_info.default_branch.clone(),
        remote_url: main_info.remote_url.clone(),
        worktree_root: None,
        sort_order: 0,
        collapsed: false,
        created_at: now_ms(),
    };
    state.store.insert_project(&project)?;
    let main_ws = Workspace {
        id: new_id(),
        project_id: project.id.clone(),
        name: main_info.branch.clone(),
        branch: main_info.branch.clone(),
        base_branch: main_info.default_branch.clone(),
        path: root,
        kind: WorkspaceKind::Main,
        pinned: false,
        archived_at: None,
        sort_order: 0,
        created_at: now_ms(),
        last_opened_at: now_ms(),
        note: None,
        pr_number: None,
    };
    state.store.insert_workspace(&main_ws)?;
    let _ = sync_worktrees(state, &project.id);
    Ok(project)
}

pub fn clone_project(state: &AppState, url: &str, parent: &str, name: Option<&str>) -> Result<Project> {
    let dest = repo::clone(url, Path::new(parent), name)?;
    add_project(state, &dest)
}

pub fn init_project(state: &AppState, path: &str) -> Result<Project> {
    let p = Path::new(path);
    if !repo::is_repo(p) {
        repo::init(p)?;
    }
    // Make an initial commit so worktrees can branch from something.
    if fl_git::git(p, &["rev-parse", "--verify", "--quiet", "HEAD"])?.code != 0 {
        let _ = fl_git::git(p, &["-c", "user.name=Forgeline", "-c", "user.email=forgeline@localhost", "commit", "--allow-empty", "-m", "Initial commit"]);
    }
    add_project(state, path)
}

/// Adopt linked worktrees created outside Forgeline; returns the number added.
pub fn sync_worktrees(state: &AppState, project_id: &str) -> Result<usize> {
    let project = state.store.project(project_id)?;
    let known: Vec<String> = state.store.workspaces(true)?.into_iter().filter(|w| w.project_id == project_id).map(|w| norm(&w.path)).collect();
    let mut added = 0;
    for wt in worktree::list(&project.path)? {
        let p = norm(&wt.path);
        if wt.bare || known.iter().any(|k| k.eq_ignore_ascii_case(&p)) || p.eq_ignore_ascii_case(&norm(&project.path)) || !Path::new(&p).exists() {
            continue;
        }
        let branch = wt.branch.clone().unwrap_or_else(|| format!("detached-{}", &wt.head.chars().take(7).collect::<String>()));
        let name = Path::new(&p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| branch.clone());
        state.store.insert_workspace(&Workspace {
            id: new_id(),
            project_id: project.id.clone(),
            name,
            branch,
            base_branch: project.default_branch.clone(),
            path: p,
            kind: WorkspaceKind::Worktree,
            pinned: false,
            archived_at: None,
            sort_order: 0,
            created_at: now_ms(),
            last_opened_at: now_ms(),
            note: None,
            pr_number: None,
        })?;
        added += 1;
    }
    Ok(added)
}

pub fn remove_project(state: &AppState, id: &str, delete_worktrees: bool) -> Result<()> {
    let project = state.store.project(id)?;
    for ws in state.store.workspaces(true)?.into_iter().filter(|w| w.project_id == id) {
        terminals::kill_workspace(state, &ws.id);
        if delete_worktrees && ws.kind == WorkspaceKind::Worktree {
            let _ = worktree::remove(Path::new(&project.path), &ws.path, true);
        }
    }
    worktree::prune(Path::new(&project.path));
    state.store.delete_project(id)
}

pub fn project_config(state: &AppState, id: &str) -> Result<ProjectConfig> {
    let p = state.store.project(id)?;
    Ok(worktree::read_config(Path::new(&p.path)))
}

// -------------------------------------------------------------- workspaces

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateReq {
    pub project_id: String,
    pub name: Option<String>,
    pub branch: Option<String>,
    pub base_branch: Option<String>,
    /// Check out `branch` (must exist) instead of creating a new one.
    pub existing_branch: bool,
    pub agent_id: Option<String>,
    pub prompt: Option<String>,
    pub run_setup: Option<bool>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Created {
    pub workspace: Workspace,
    pub terminals: Vec<TerminalInfo>,
    pub warnings: Vec<String>,
}

pub fn create(state: &AppState, req: CreateReq) -> Result<Created> {
    let project = state.store.project(&req.project_id)?;
    let settings = state.store.settings()?;
    let repo_path = Path::new(&project.path);
    if !repo_path.is_dir() {
        return Err(Error::NotFound(format!("repository folder {}", project.path)));
    }
    let mut warnings = Vec::new();

    let base = req.base_branch.clone().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| project.default_branch.clone());
    let display_name = req.name.clone().map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or_else(names::random_name);

    let branch = if req.existing_branch {
        let b = req.branch.clone().filter(|b| !b.is_empty()).ok_or_else(|| Error::Invalid("pick a branch to check out".into()))?;
        // `origin/foo` -> create a local tracking branch `foo`.
        b.strip_prefix("origin/").map(str::to_string).unwrap_or(b)
    } else {
        let wanted = match req.branch.as_deref().filter(|b| !b.trim().is_empty()) {
            Some(b) => names::slug(b),
            None => format!("{}{}", settings.git.branch_prefix, names::slug(&display_name)),
        };
        if wanted.is_empty() {
            return Err(Error::Invalid("could not derive a valid branch name".into()));
        }
        let mut cand = wanted.clone();
        let mut n = 2;
        while worktree::branch_exists(repo_path, &cand) {
            cand = format!("{wanted}-{n}");
            n += 1;
        }
        cand
    };

    let root = project.worktree_root.clone().map(PathBuf::from).unwrap_or_else(|| worktree::default_root(&project.name));
    let dir_base = names::slug(&display_name).replace('/', "-");
    let dir_base = if dir_base.is_empty() { "workspace".to_string() } else { dir_base };
    let mut dest = root.join(&dir_base);
    let mut n = 2;
    while dest.exists() {
        dest = root.join(format!("{dir_base}-{n}"));
        n += 1;
    }

    let existing_local = req.existing_branch && worktree::branch_exists(repo_path, &branch);
    if req.existing_branch && !existing_local {
        // Remote-only branch: create a local branch tracking it.
        fl_git::git_ok(repo_path, &["fetch", "origin", &branch]).ok();
        worktree::add(&worktree::AddOptions { repo: repo_path, dest: &dest, branch: &branch, base: &format!("origin/{branch}"), existing_branch: false })?;
    } else {
        worktree::add(&worktree::AddOptions { repo: repo_path, dest: &dest, branch: &branch, base: &base, existing_branch: existing_local })?;
    }

    if settings.git.copy_env_files {
        if let Err(e) = worktree::copy_env_files(repo_path, &dest) {
            warnings.push(format!("Could not copy env files: {e}"));
        }
    }

    let ws = Workspace {
        id: new_id(),
        project_id: project.id.clone(),
        name: display_name,
        branch,
        base_branch: base,
        path: norm(&dest.to_string_lossy()),
        kind: WorkspaceKind::Worktree,
        pinned: false,
        archived_at: None,
        sort_order: 0,
        created_at: now_ms(),
        last_opened_at: now_ms(),
        note: req.note.clone(),
        pr_number: None,
    };
    state.store.insert_workspace(&ws)?;

    let mut terms = Vec::new();
    let cfg = worktree::read_config(repo_path);
    if req.run_setup.unwrap_or(settings.git.run_setup_scripts) && !cfg.setup.is_empty() {
        match terminals::spawn(state, SpawnReq { workspace_id: ws.id.clone(), title: Some("Setup".into()), command: Some(cfg.setup.join("\r")), ..Default::default() }) {
            Ok(t) => terms.push(t),
            Err(e) => warnings.push(format!("Setup script failed to start: {e}")),
        }
    }
    if let Some(agent) = req.agent_id.clone().filter(|a| !a.is_empty()) {
        match terminals::spawn(state, SpawnReq { workspace_id: ws.id.clone(), agent_id: Some(agent), prompt: req.prompt.clone(), ..Default::default() }) {
            Ok(t) => terms.push(t),
            Err(e) => warnings.push(format!("Could not start agent: {e}")),
        }
    }
    Ok(Created { workspace: ws, terminals: terms, warnings })
}

/// Run a shell command line with a timeout. Used for teardown scripts.
fn run_script(cmdline: &str, cwd: &Path, env: &[(String, String)], timeout: Duration) -> Result<()> {
    let bash = ["C:/Program Files/Git/bin/bash.exe", "C:/Program Files (x86)/Git/bin/bash.exe"].iter().find(|p| Path::new(p).is_file());
    let use_bash = cmdline.trim_start().starts_with("./") || cmdline.trim_end().ends_with(".sh");
    let mut cmd = match (use_bash, bash) {
        (true, Some(b)) => {
            let mut c = fl_git::runner::command(b);
            c.args(["-lc", cmdline]);
            c
        }
        _ => {
            let mut c = fl_git::runner::command(if cfg!(windows) { "cmd" } else { "sh" });
            c.args([if cfg!(windows) { "/C" } else { "-c" }, cmdline]);
            c
        }
    };
    cmd.current_dir(cwd).envs(env.iter().cloned()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    let start = Instant::now();
    loop {
        match child.try_wait()? {
            Some(st) if st.success() => return Ok(()),
            Some(st) => return Err(Error::msg(format!("`{cmdline}` exited with {}", st.code().unwrap_or(-1)))),
            None if start.elapsed() > timeout => {
                fl_pty::manager::kill_tree(child.id());
                return Err(Error::msg(format!("`{cmdline}` timed out")));
            }
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DeleteReq {
    pub id: String,
    pub delete_branch: bool,
    pub force: bool,
    pub run_teardown: bool,
}

pub fn delete(state: &AppState, req: DeleteReq) -> Result<Vec<String>> {
    let ws = state.store.workspace(&req.id)?;
    if ws.kind == WorkspaceKind::Main {
        return Err(Error::Invalid("the main checkout can't be deleted — remove the project instead".into()));
    }
    let project = state.store.project(&ws.project_id)?;
    let mut warnings = Vec::new();
    terminals::kill_workspace(state, &ws.id);
    state.watchers.lock().remove(&ws.id);

    if req.run_teardown {
        let cfg = worktree::read_config(Path::new(&project.path));
        let env = vec![("FORGELINE_ROOT_PATH".to_string(), project.path.clone()), ("FORGELINE_WORKSPACE_PATH".to_string(), ws.path.clone()), ("FORGELINE_WORKSPACE_NAME".to_string(), ws.name.clone())];
        for c in &cfg.teardown {
            if let Err(e) = run_script(c, Path::new(&ws.path), &env, Duration::from_secs(120)) {
                warnings.push(e.to_string());
            }
        }
    }
    if Path::new(&ws.path).exists() {
        // Processes that just exited may still hold handles for a moment on Windows.
        let mut last = None;
        for _ in 0..4 {
            match worktree::remove(Path::new(&project.path), &ws.path, req.force) {
                Ok(()) => {
                    last = None;
                    break;
                }
                Err(e) => {
                    last = Some(e);
                    std::thread::sleep(Duration::from_millis(400));
                }
            }
        }
        if let Some(e) = last {
            return Err(Error::Git(format!("{e}. Close programs using the folder, or delete with force.")));
        }
    } else {
        worktree::prune(Path::new(&project.path));
    }
    if req.delete_branch {
        if let Err(e) = branches::delete(&project.path, &ws.branch, true) {
            warnings.push(format!("Branch {} not deleted: {e}", ws.branch));
        }
    }
    state.store.delete_workspace(&ws.id)?;
    Ok(warnings)
}

pub fn archive(state: &AppState, id: &str, archived: bool) -> Result<()> {
    if archived {
        terminals::kill_workspace(state, id);
        state.watchers.lock().remove(id);
    }
    state.store.set_archived(id, if archived { Some(now_ms()) } else { None })
}

/// Rename display name and optionally the git branch.
pub fn rename(state: &AppState, id: &str, name: &str, branch: Option<&str>) -> Result<Workspace> {
    let mut ws = state.store.workspace(id)?;
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::Invalid("name can't be empty".into()));
    }
    ws.name = name.into();
    if let Some(b) = branch.map(str::trim).filter(|b| !b.is_empty() && *b != ws.branch) {
        let b = names::slug(b);
        branches::rename_current(&ws.path, &b)?;
        ws.branch = b;
    }
    state.store.update_workspace(&ws)?;
    Ok(ws)
}

/// Workspaces whose folder no longer exists on disk.
pub fn missing(state: &AppState) -> Result<Vec<String>> {
    Ok(state.store.workspaces(false)?.into_iter().filter(|w| !Path::new(&w.path).is_dir()).map(|w| w.id).collect())
}
