use crate::runner::{git, git_ok};
use fl_core::{Error, Result};
use serde::Serialize;
use std::path::Path;

pub fn stage(repo: impl AsRef<Path>, paths: &[String]) -> Result<()> {
    run_paths(repo, &["add", "-A", "--"], paths)
}

pub fn unstage(repo: impl AsRef<Path>, paths: &[String]) -> Result<()> {
    let repo = repo.as_ref();
    // On an unborn branch `reset HEAD` fails; use `rm --cached` instead.
    if git(repo, &["rev-parse", "--verify", "--quiet", "HEAD"])?.code != 0 {
        return run_paths(repo, &["rm", "--cached", "-r", "-q", "--"], paths);
    }
    run_paths(repo, &["reset", "-q", "HEAD", "--"], paths)
}

pub fn stage_all(repo: impl AsRef<Path>) -> Result<()> {
    git_ok(repo, &["add", "-A"]).map(|_| ())
}

pub fn unstage_all(repo: impl AsRef<Path>) -> Result<()> {
    let repo = repo.as_ref();
    if git(repo, &["rev-parse", "--verify", "--quiet", "HEAD"])?.code != 0 {
        git_ok(repo, &["rm", "--cached", "-r", "-q", "."]).map(|_| ())
    } else {
        git_ok(repo, &["reset", "-q"]).map(|_| ())
    }
}

/// Discard working-tree changes. Untracked files are deleted; tracked files restored from the index.
pub fn discard(repo: impl AsRef<Path>, tracked: &[String], untracked: &[String]) -> Result<()> {
    let repo = repo.as_ref();
    if !tracked.is_empty() {
        run_paths(repo, &["checkout", "--"], tracked)?;
    }
    if !untracked.is_empty() {
        run_paths(repo, &["clean", "-fdq", "--"], untracked)?;
    }
    Ok(())
}

fn run_paths(repo: impl AsRef<Path>, base: &[&str], paths: &[String]) -> Result<()> {
    if paths.is_empty() {
        return Ok(());
    }
    // Chunk to stay below Windows' command-line length limit.
    for chunk in paths.chunks(100) {
        let mut args: Vec<&str> = base.to_vec();
        args.extend(chunk.iter().map(|s| s.as_str()));
        git_ok(&repo, &args)?;
    }
    Ok(())
}

pub fn commit(repo: impl AsRef<Path>, message: &str, amend: bool, stage_everything: bool) -> Result<String> {
    let repo = repo.as_ref();
    if message.trim().is_empty() && !amend {
        return Err(Error::Invalid("commit message is empty".into()));
    }
    if stage_everything {
        stage_all(repo)?;
    }
    let mut args = vec!["commit"];
    if amend {
        args.push("--amend");
    }
    if message.trim().is_empty() {
        args.push("--no-edit");
    } else {
        args.push("-m");
        args.push(message);
    }
    git_ok(repo, &args)?;
    Ok(git_ok(repo, &["rev-parse", "--short", "HEAD"])?.trim().to_string())
}

pub fn push(repo: impl AsRef<Path>, force_with_lease: bool) -> Result<String> {
    let repo = repo.as_ref();
    let has_upstream = git(repo, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])?.code == 0;
    let mut args = vec!["push"];
    if force_with_lease {
        args.push("--force-with-lease");
    }
    if !has_upstream {
        args.extend(["-u", "origin", "HEAD"]);
    }
    let o = git(repo, &args)?;
    if o.code != 0 {
        return Err(Error::Git(o.stderr.trim().to_string()));
    }
    Ok(format!("{}{}", o.stdout, o.stderr).trim().to_string())
}

pub fn pull(repo: impl AsRef<Path>, rebase: bool) -> Result<String> {
    let args: Vec<&str> = if rebase { vec!["pull", "--rebase", "--autostash"] } else { vec!["pull", "--no-rebase"] };
    let o = git(repo, &args)?;
    if o.code != 0 {
        return Err(Error::Git(o.stderr.trim().to_string()));
    }
    Ok(o.stdout.trim().to_string())
}

pub fn fetch(repo: impl AsRef<Path>) -> Result<()> {
    git_ok(repo, &["fetch", "--all", "--prune", "-q"]).map(|_| ())
}

/// Merge or rebase onto a base branch (e.g. keep a worktree current with `main`).
pub fn integrate(repo: impl AsRef<Path>, base: &str, rebase: bool) -> Result<String> {
    let target = if git(&repo, &["rev-parse", "--verify", "--quiet", &format!("origin/{base}")])?.code == 0 {
        format!("origin/{base}")
    } else {
        base.to_string()
    };
    let o = if rebase { git(&repo, &["rebase", "--autostash", &target])? } else { git(&repo, &["merge", "--no-edit", &target])? };
    if o.code != 0 {
        return Err(Error::Git(format!("{}{}", o.stdout, o.stderr).trim().to_string()));
    }
    Ok(o.stdout.trim().to_string())
}

pub fn abort_integrate(repo: impl AsRef<Path>) {
    let r = repo.as_ref();
    let _ = git(r, &["rebase", "--abort"]);
    let _ = git(r, &["merge", "--abort"]);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub hash: String,
    pub short: String,
    pub author: String,
    pub email: String,
    pub date: i64,
    pub subject: String,
    pub body: String,
}

pub fn log(repo: impl AsRef<Path>, limit: u32, range: Option<&str>) -> Result<Vec<LogEntry>> {
    let n = format!("-n{limit}");
    let mut args = vec!["log", &n, "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%ct%x1f%s%x1f%b%x1e"];
    if let Some(r) = range {
        args.push(r);
    }
    let o = git(&repo, &args)?;
    if o.code != 0 {
        // Unborn branch: no commits yet.
        return Ok(vec![]);
    }
    Ok(o.stdout
        .split('\x1e')
        .filter(|r| !r.trim().is_empty())
        .filter_map(|r| {
            let f: Vec<&str> = r.trim_start_matches('\n').split('\x1f').collect();
            if f.len() < 7 { return None; }
            Some(LogEntry {
                hash: f[0].into(), short: f[1].into(), author: f[2].into(), email: f[3].into(),
                date: f[4].parse().unwrap_or(0), subject: f[5].into(), body: f[6].trim().into(),
            })
        })
        .collect())
}

pub fn last_message(repo: impl AsRef<Path>) -> String {
    git_ok(repo, &["log", "-1", "--format=%B"]).unwrap_or_default().trim().to_string()
}

pub fn stash_push(repo: impl AsRef<Path>, message: &str) -> Result<()> {
    git_ok(repo, &["stash", "push", "-u", "-m", message]).map(|_| ())
}

pub fn stash_pop(repo: impl AsRef<Path>) -> Result<()> {
    git_ok(repo, &["stash", "pop"]).map(|_| ())
}
