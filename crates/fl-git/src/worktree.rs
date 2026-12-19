use crate::runner::{git, git_ok};
use fl_core::{Error, ProjectConfig, Result};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeEntry {
    pub path: String,
    pub head: String,
    pub branch: Option<String>,
    pub bare: bool,
    pub detached: bool,
    pub locked: bool,
    pub prunable: bool,
}

pub fn list(repo: impl AsRef<Path>) -> Result<Vec<WorktreeEntry>> {
    let out = git_ok(repo, &["worktree", "list", "--porcelain", "-z"])?;
    let mut res = Vec::new();
    let mut cur: Option<WorktreeEntry> = None;
    for field in out.split('\0') {
        if field.is_empty() {
            if let Some(c) = cur.take() {
                res.push(c);
            }
            continue;
        }
        let (k, v) = field.split_once(' ').unwrap_or((field, ""));
        match k {
            "worktree" => {
                if let Some(c) = cur.take() {
                    res.push(c);
                }
                cur = Some(WorktreeEntry {
                    path: v.replace('\\', "/"),
                    head: String::new(),
                    branch: None,
                    bare: false,
                    detached: false,
                    locked: false,
                    prunable: false,
                });
            }
            "HEAD" => if let Some(c) = cur.as_mut() { c.head = v.into() },
            "branch" => if let Some(c) = cur.as_mut() { c.branch = Some(v.trim_start_matches("refs/heads/").into()) },
            "bare" => if let Some(c) = cur.as_mut() { c.bare = true },
            "detached" => if let Some(c) = cur.as_mut() { c.detached = true },
            "locked" => if let Some(c) = cur.as_mut() { c.locked = true },
            "prunable" => if let Some(c) = cur.as_mut() { c.prunable = true },
            _ => {}
        }
    }
    if let Some(c) = cur.take() {
        res.push(c);
    }
    Ok(res)
}

/// Default location for new worktrees: `~/.forgeline/worktrees/<project>/<name>`.
pub fn default_root(project_name: &str) -> PathBuf {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join(".forgeline").join("worktrees").join(crate::names::slug(project_name))
}

pub struct AddOptions<'a> {
    pub repo: &'a Path,
    pub dest: &'a Path,
    pub branch: &'a str,
    pub base: &'a str,
    /// Check out an existing branch instead of creating a new one.
    pub existing_branch: bool,
}

pub fn add(o: &AddOptions) -> Result<()> {
    if o.dest.exists() && std::fs::read_dir(o.dest).map(|mut d| d.next().is_some()).unwrap_or(false) {
        return Err(Error::Invalid(format!("{} already exists and is not empty", o.dest.display())));
    }
    if let Some(parent) = o.dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let dest = o.dest.to_string_lossy().to_string();
    if o.existing_branch {
        git_ok(o.repo, &["worktree", "add", &dest, o.branch])?;
    } else {
        // Prefer origin/<base> when it exists so new work starts from the latest upstream.
        let remote_base = format!("origin/{}", o.base);
        let start = if git(o.repo, &["rev-parse", "--verify", "--quiet", &remote_base]).map(|x| x.code == 0).unwrap_or(false)
            && !branch_exists(o.repo, o.base)
        {
            remote_base
        } else {
            o.base.to_string()
        };
        git_ok(o.repo, &["worktree", "add", "-b", o.branch, &dest, &start])?;
    }
    Ok(())
}

pub fn branch_exists(repo: &Path, name: &str) -> bool {
    let r = format!("refs/heads/{name}");
    git(repo, &["show-ref", "--verify", "--quiet", &r]).map(|o| o.code == 0).unwrap_or(false)
}

pub fn remove(repo: &Path, path: &str, force: bool) -> Result<()> {
    let mut args = vec!["worktree", "remove"];
    if force {
        args.push("--force");
    }
    args.push(path);
    match git_ok(repo, &args) {
        Ok(_) => Ok(()),
        Err(e) => {
            // Directory may be gone or locked by a process: fall back to prune + best-effort delete.
            if force {
                let _ = std::fs::remove_dir_all(path);
                let _ = git(repo, &["worktree", "prune"]);
                if Path::new(path).exists() { Err(e) } else { Ok(()) }
            } else {
                Err(e)
            }
        }
    }
}

pub fn delete_branch(repo: &Path, branch: &str) -> Result<()> {
    git_ok(repo, &["branch", "-D", branch]).map(|_| ())
}

pub fn prune(repo: &Path) {
    let _ = git(repo, &["worktree", "prune"]);
}

/// Read `.forgeline/config.json` (falling back to `.superset/config.json` for upstream compatibility).
pub fn read_config(root: &Path) -> ProjectConfig {
    for rel in [".forgeline/config.local.json", ".forgeline/config.json", ".paradev/config.local.json", ".paradev/config.json", ".superset/config.json"] {
        if let Ok(txt) = std::fs::read_to_string(root.join(rel)) {
            if let Ok(c) = serde_json::from_str::<ProjectConfig>(&txt) {
                return c;
            }
        }
    }
    ProjectConfig::default()
}

/// Copy gitignored env files (`.env`, `.env.local`, ...) so a fresh worktree is runnable.
pub fn copy_env_files(from: &Path, to: &Path) -> Result<Vec<String>> {
    let out = git_ok(from, &["ls-files", "--others", "--ignored", "--exclude-standard", "-z"]).unwrap_or_default();
    let mut copied = Vec::new();
    for rel in out.split('\0').filter(|s| !s.is_empty()) {
        let file = rel.rsplit('/').next().unwrap_or(rel);
        let is_env = file == ".env" || file.starts_with(".env.") || file.ends_with(".env");
        if !is_env || rel.contains("node_modules/") {
            continue;
        }
        let dst = to.join(rel);
        if dst.exists() {
            continue;
        }
        if let Some(p) = dst.parent() {
            std::fs::create_dir_all(p)?;
        }
        if std::fs::copy(from.join(rel), &dst).is_ok() {
            copied.push(rel.to_string());
        }
    }
    Ok(copied)
}
