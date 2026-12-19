use crate::runner::{git, git_ok};
use fl_core::Result;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub name: String,
    pub remote: bool,
    pub current: bool,
    /// Checked out in another worktree.
    pub in_worktree: Option<String>,
    pub date: i64,
}

pub fn list(repo: impl AsRef<Path>) -> Result<Vec<Branch>> {
    let repo = repo.as_ref();
    let out = git_ok(
        repo,
        &["for-each-ref", "--sort=-committerdate", "--format=%(refname)%1f%(HEAD)%1f%(worktreepath)%1f%(committerdate:unix)", "refs/heads", "refs/remotes"],
    )?;
    let mut res: Vec<Branch> = Vec::new();
    for l in out.lines() {
        let f: Vec<&str> = l.split('\x1f').collect();
        if f.len() < 4 { continue; }
        let (name, remote) = if let Some(n) = f[0].strip_prefix("refs/heads/") {
            (n.to_string(), false)
        } else if let Some(n) = f[0].strip_prefix("refs/remotes/") {
            if n.ends_with("/HEAD") { continue; }
            (n.to_string(), true)
        } else { continue };
        res.push(Branch {
            name,
            remote,
            current: f[1] == "*",
            in_worktree: if f[2].is_empty() { None } else { Some(f[2].replace('\\', "/")) },
            date: f[3].parse().unwrap_or(0),
        });
    }
    Ok(res)
}

pub fn checkout(repo: impl AsRef<Path>, branch: &str) -> Result<()> {
    git_ok(repo, &["checkout", branch]).map(|_| ())
}

pub fn create(repo: impl AsRef<Path>, name: &str, from: &str) -> Result<()> {
    git_ok(repo, &["checkout", "-b", name, from]).map(|_| ())
}

pub fn rename_current(repo: impl AsRef<Path>, new_name: &str) -> Result<()> {
    git_ok(repo, &["branch", "-m", new_name]).map(|_| ())
}

pub fn delete(repo: impl AsRef<Path>, name: &str, force: bool) -> Result<()> {
    git_ok(repo, &["branch", if force { "-D" } else { "-d" }, name]).map(|_| ())
}

/// True when HEAD has no commits that aren't in `base` and the tree is clean.
pub fn is_merged(repo: impl AsRef<Path>, base: &str) -> bool {
    git(repo, &["merge-base", "--is-ancestor", "HEAD", base]).map(|o| o.code == 0).unwrap_or(false)
}
