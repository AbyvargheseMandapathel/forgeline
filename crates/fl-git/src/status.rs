use crate::runner::{git, git_ok};
use fl_core::Result;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub orig_path: Option<String>,
    /// Index (staged) status letter, `.` when unchanged.
    pub index: char,
    /// Worktree (unstaged) status letter, `.` when unchanged; `?` for untracked.
    pub worktree: char,
    pub staged: bool,
    pub unstaged: bool,
    pub untracked: bool,
    pub conflicted: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RepoStatus {
    pub branch: String,
    pub head: String,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub files: Vec<FileChange>,
    pub detached: bool,
}

pub fn status(path: impl AsRef<Path>) -> Result<RepoStatus> {
    let out = git_ok(path, &["status", "--porcelain=v2", "-b", "-z", "--untracked-files=all"])?;
    Ok(parse(&out))
}

pub fn parse(out: &str) -> RepoStatus {
    let mut st = RepoStatus::default();
    let mut it = out.split('\0').peekable();
    while let Some(rec) = it.next() {
        if rec.is_empty() {
            continue;
        }
        if let Some(h) = rec.strip_prefix("# ") {
            let (k, v) = h.split_once(' ').unwrap_or((h, ""));
            match k {
                "branch.oid" => st.head = v.chars().take(8).collect(),
                "branch.head" => {
                    st.detached = v == "(detached)";
                    st.branch = v.to_string();
                }
                "branch.upstream" => st.upstream = Some(v.to_string()),
                "branch.ab" => {
                    let mut p = v.split(' ');
                    st.ahead = p.next().and_then(|s| s.trim_start_matches('+').parse().ok()).unwrap_or(0);
                    st.behind = p.next().and_then(|s| s.trim_start_matches('-').parse().ok()).unwrap_or(0);
                }
                _ => {}
            }
            continue;
        }
        let kind = rec.as_bytes()[0];
        match kind {
            b'1' => {
                // 1 XY sub mH mI mW hH hI path
                let f: Vec<&str> = rec.splitn(9, ' ').collect();
                if f.len() == 9 {
                    st.files.push(change(f[8], None, f[1]));
                }
            }
            b'2' => {
                // 2 XY sub mH mI mW hH hI Xscore path \0 origPath
                let f: Vec<&str> = rec.splitn(10, ' ').collect();
                let orig = it.next().map(|s| s.to_string());
                if f.len() == 10 {
                    st.files.push(change(f[9], orig, f[1]));
                }
            }
            b'u' => {
                let f: Vec<&str> = rec.splitn(11, ' ').collect();
                if f.len() == 11 {
                    let mut c = change(f[10], None, f[1]);
                    c.conflicted = true;
                    c.staged = false;
                    c.unstaged = true;
                    st.files.push(c);
                }
            }
            b'?' => {
                let p = &rec[2..];
                st.files.push(FileChange {
                    path: p.to_string(),
                    orig_path: None,
                    index: '.',
                    worktree: '?',
                    staged: false,
                    unstaged: true,
                    untracked: true,
                    conflicted: false,
                });
            }
            _ => {}
        }
    }
    st.files.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    st
}

fn change(path: &str, orig: Option<String>, xy: &str) -> FileChange {
    let mut ch = xy.chars();
    let x = ch.next().unwrap_or('.');
    let y = ch.next().unwrap_or('.');
    FileChange {
        path: path.to_string(),
        orig_path: orig,
        index: x,
        worktree: y,
        staged: x != '.',
        unstaged: y != '.',
        untracked: false,
        conflicted: false,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchDiffFile {
    pub path: String,
    pub status: String,
    pub additions: u32,
    pub deletions: u32,
}

/// Files changed on HEAD relative to the merge-base with `base` (what a PR would contain).
pub fn branch_changes(path: impl AsRef<Path>, base: &str) -> Result<Vec<BranchDiffFile>> {
    let range = format!("{base}...HEAD");
    let names = git(&path, &["diff", "--name-status", "-z", &range])?;
    let nums = git(&path, &["diff", "--numstat", "-z", &range])?;
    let mut stat: std::collections::HashMap<String, (u32, u32)> = Default::default();
    {
        let mut it = nums.stdout.split('\0');
        while let Some(rec) = it.next() {
            if rec.is_empty() { continue; }
            let mut p = rec.splitn(3, '\t');
            let a = p.next().unwrap_or("0").parse().unwrap_or(0);
            let d = p.next().unwrap_or("0").parse().unwrap_or(0);
            let mut name = p.next().unwrap_or("").to_string();
            if name.is_empty() {
                // rename: old\0new
                let _old = it.next();
                name = it.next().unwrap_or("").to_string();
            }
            stat.insert(name, (a, d));
        }
    }
    let mut res = Vec::new();
    let mut it = names.stdout.split('\0');
    while let Some(s) = it.next() {
        if s.is_empty() { continue; }
        let code = s.chars().next().unwrap_or('M');
        let p = if code == 'R' || code == 'C' { it.next(); it.next() } else { it.next() };
        if let Some(p) = p {
            let (a, d) = stat.get(p).copied().unwrap_or((0, 0));
            res.push(BranchDiffFile { path: p.to_string(), status: code.to_string(), additions: a, deletions: d });
        }
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_v2() {
        let raw = "# branch.oid abcdef1234567\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0\
1 .M N... 100644 100644 100644 a b src/a.rs\0\
1 A. N... 000000 100644 100644 a b new.txt\0\
2 R. N... 100644 100644 100644 a b R100 to.txt\0from.txt\0\
? untracked file.txt\0";
        let s = parse(raw);
        assert_eq!(s.branch, "main");
        assert_eq!((s.ahead, s.behind), (2, 1));
        assert_eq!(s.files.len(), 4);
        let r = s.files.iter().find(|f| f.path == "to.txt").unwrap();
        assert_eq!(r.orig_path.as_deref(), Some("from.txt"));
        assert!(s.files.iter().any(|f| f.untracked && f.path == "untracked file.txt"));
        let a = s.files.iter().find(|f| f.path == "new.txt").unwrap();
        assert!(a.staged && !a.unstaged);
    }
}
