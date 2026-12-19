use crate::runner::{git, git_ok};
use fl_core::{Error, Result};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub root: String,
    pub name: String,
    pub branch: String,
    pub default_branch: String,
    pub remote_url: Option<String>,
}

pub fn is_repo(path: impl AsRef<Path>) -> bool {
    git(path, &["rev-parse", "--is-inside-work-tree"])
        .map(|o| o.code == 0 && o.stdout.trim() == "true")
        .unwrap_or(false)
}

pub fn repo_root(path: impl AsRef<Path>) -> Result<String> {
    let out = git_ok(path, &["rev-parse", "--show-toplevel"])?;
    Ok(out.trim().replace('\\', "/"))
}

/// The *main* worktree of the repository containing `path` (resolves linked worktrees).
pub fn main_worktree_root(path: impl AsRef<Path>) -> Result<String> {
    let out = git_ok(path, &["rev-parse", "--path-format=absolute", "--git-common-dir"])?;
    let common = PathBuf::from(out.trim());
    let root = if common.file_name().map(|n| n == ".git").unwrap_or(false) {
        common.parent().map(|p| p.to_path_buf()).unwrap_or(common)
    } else {
        common
    };
    Ok(root.to_string_lossy().replace('\\', "/"))
}

pub fn current_branch(path: impl AsRef<Path>) -> Result<String> {
    let o = git(&path, &["symbolic-ref", "--short", "-q", "HEAD"])?;
    if o.code == 0 && !o.stdout.trim().is_empty() {
        return Ok(o.stdout.trim().to_string());
    }
    let sha = git_ok(&path, &["rev-parse", "--short", "HEAD"]).unwrap_or_default();
    Ok(format!("(detached {})", sha.trim()))
}

pub fn remote_url(path: impl AsRef<Path>) -> Option<String> {
    git_ok(path, &["remote", "get-url", "origin"]).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub fn default_branch(path: impl AsRef<Path>) -> String {
    let p = path.as_ref();
    if let Ok(o) = git_ok(p, &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]) {
        let b = o.trim().trim_start_matches("origin/").to_string();
        if !b.is_empty() {
            return b;
        }
    }
    for cand in ["main", "master", "develop", "trunk"] {
        let r = format!("refs/heads/{cand}");
        if git(p, &["show-ref", "--verify", "--quiet", &r]).map(|o| o.code == 0).unwrap_or(false) {
            return cand.to_string();
        }
    }
    current_branch(p).unwrap_or_else(|_| "main".into())
}

pub fn info(path: impl AsRef<Path>) -> Result<RepoInfo> {
    let p = path.as_ref();
    if !p.exists() {
        return Err(Error::NotFound(p.display().to_string()));
    }
    if !is_repo(p) {
        return Err(Error::Invalid(format!("{} is not a git repository", p.display())));
    }
    let root = repo_root(p)?;
    let name = Path::new(&root).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "repo".into());
    Ok(RepoInfo {
        branch: current_branch(p)?,
        default_branch: default_branch(p),
        remote_url: remote_url(p),
        root,
        name,
    })
}

/// `git clone`, returning the destination path. `dest_parent` must exist.
pub fn clone(url: &str, dest_parent: &Path, dir_name: Option<&str>) -> Result<String> {
    let name = match dir_name {
        Some(n) if !n.trim().is_empty() => n.trim().to_string(),
        _ => url
            .trim_end_matches('/')
            .rsplit(['/', ':'])
            .next()
            .unwrap_or("repo")
            .trim_end_matches(".git")
            .to_string(),
    };
    if name.is_empty() {
        return Err(Error::Invalid("could not derive a folder name from the URL".into()));
    }
    let dest = dest_parent.join(&name);
    if dest.exists() {
        return Err(Error::Invalid(format!("{} already exists", dest.display())));
    }
    git_ok(dest_parent, &["clone", "--", url, &name])?;
    Ok(dest.to_string_lossy().replace('\\', "/"))
}

pub fn init(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path)?;
    git_ok(path, &["init", "-b", "main"])?;
    Ok(())
}
