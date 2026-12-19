use fl_core::{Error, Result};
use serde::Serialize;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub dir: bool,
    pub ignored: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    pub path: String,
    pub content: String,
    pub binary: bool,
    pub truncated: bool,
    pub size: u64,
    pub mtime: i64,
}

const MAX_READ: u64 = 4 * 1024 * 1024;

/// Join `rel` onto `root`, refusing anything that escapes the root (`..`, absolute paths).
pub fn safe_join(root: &Path, rel: &str) -> Result<PathBuf> {
    let rel_path = Path::new(rel);
    if rel_path.is_absolute() {
        return Err(Error::Invalid("absolute paths are not allowed".into()));
    }
    let mut out = root.to_path_buf();
    for c in rel_path.components() {
        match c {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            _ => return Err(Error::Invalid(format!("path escapes workspace: {rel}"))),
        }
    }
    Ok(out)
}

pub fn list_dir(root: &Path, rel: &str) -> Result<Vec<DirEntry>> {
    let dir = safe_join(root, rel)?;
    let mut res = Vec::new();
    let mut wb = ignore::WalkBuilder::new(&dir);
    wb.max_depth(Some(1)).hidden(false).git_ignore(true).git_global(true).git_exclude(true).require_git(false);
    wb.filter_entry(|e| e.file_name() != ".git");
    for e in wb.build().flatten() {
        if e.depth() == 0 { continue; }
        let name = e.file_name().to_string_lossy().into_owned();
        let p = if rel.is_empty() { name.clone() } else { format!("{}/{}", rel.trim_end_matches('/'), name) };
        res.push(DirEntry { name, path: p, dir: e.file_type().map(|t| t.is_dir()).unwrap_or(false), ignored: false });
    }
    // Also surface gitignored entries (greyed out) except heavy dirs.
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if name == ".git" || res.iter().any(|r| r.name == name) { continue; }
            let p = if rel.is_empty() { name.clone() } else { format!("{}/{}", rel.trim_end_matches('/'), name) };
            res.push(DirEntry { name, path: p, dir: e.file_type().map(|t| t.is_dir()).unwrap_or(false), ignored: true });
        }
    }
    res.sort_by(|a, b| b.dir.cmp(&a.dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(res)
}

pub fn read_text(root: &Path, rel: &str) -> Result<FileContent> {
    let p = safe_join(root, rel)?;
    let meta = std::fs::metadata(&p).map_err(|_| Error::NotFound(rel.into()))?;
    let size = meta.len();
    let mtime = meta.modified().ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
    let mut buf = std::fs::read(&p)?;
    let truncated = size > MAX_READ;
    if truncated {
        buf.truncate(MAX_READ as usize);
    }
    let binary = buf.iter().take(8000).any(|b| *b == 0);
    Ok(FileContent {
        path: rel.into(),
        content: if binary { String::new() } else { String::from_utf8_lossy(&buf).into_owned() },
        binary,
        truncated,
        size,
        mtime,
    })
}

/// Write a file. When `expected_mtime` is given and the file changed on disk meanwhile, fails with a conflict.
pub fn write_text(root: &Path, rel: &str, content: &str, expected_mtime: Option<i64>) -> Result<i64> {
    let p = safe_join(root, rel)?;
    if let (Some(exp), Ok(meta)) = (expected_mtime, std::fs::metadata(&p)) {
        let cur = meta.modified().ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
        if cur != exp && exp != 0 {
            return Err(Error::Msg("conflict: file changed on disk".into()));
        }
    }
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&p, content)?;
    Ok(std::fs::metadata(&p)?.modified().ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0))
}

pub fn create_entry(root: &Path, rel: &str, dir: bool) -> Result<()> {
    let p = safe_join(root, rel)?;
    if p.exists() { return Err(Error::Invalid(format!("{rel} already exists"))); }
    if dir { std::fs::create_dir_all(&p)?; } else {
        if let Some(parent) = p.parent() { std::fs::create_dir_all(parent)?; }
        std::fs::write(&p, "")?;
    }
    Ok(())
}

pub fn rename_entry(root: &Path, from: &str, to: &str) -> Result<()> {
    let (a, b) = (safe_join(root, from)?, safe_join(root, to)?);
    if b.exists() { return Err(Error::Invalid(format!("{to} already exists"))); }
    if let Some(parent) = b.parent() { std::fs::create_dir_all(parent)?; }
    std::fs::rename(a, b)?;
    Ok(())
}

pub fn delete_entry(root: &Path, rel: &str) -> Result<()> {
    let p = safe_join(root, rel)?;
    if p.is_dir() { std::fs::remove_dir_all(p)?; } else { std::fs::remove_file(p)?; }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMatch {
    pub path: String,
    pub score: i32,
    /// Matched character positions in `path`, for highlighting.
    pub positions: Vec<usize>,
}

/// Fuzzy subsequence score. Rewards consecutive runs, word starts and filename hits.
pub fn fuzzy(query: &str, target: &str) -> Option<(i32, Vec<usize>)> {
    if query.is_empty() {
        return Some((0, vec![]));
    }
    let q: Vec<char> = query.to_lowercase().chars().collect();
    let t: Vec<char> = target.chars().collect();
    let tl: Vec<char> = target.to_lowercase().chars().collect();
    let name_start = t.iter().rposition(|c| *c == '/').map(|i| i + 1).unwrap_or(0);
    let (mut qi, mut score, mut last, mut pos) = (0usize, 0i32, usize::MAX, Vec::new());
    for (i, c) in tl.iter().enumerate() {
        if qi < q.len() && *c == q[qi] {
            let mut s = 1;
            if last != usize::MAX && i == last + 1 { s += 5; }
            if i == 0 || matches!(t[i - 1], '/' | '_' | '-' | '.' | ' ') { s += 4; }
            if i >= name_start { s += 3; }
            if t[i].is_uppercase() && i > 0 && t[i - 1].is_lowercase() { s += 3; }
            score += s;
            last = i;
            pos.push(i);
            qi += 1;
        }
    }
    if qi < q.len() { return None; }
    score -= (t.len() as i32) / 8;
    Some((score, pos))
}

pub fn search_files(root: &Path, query: &str, limit: usize) -> Vec<FileMatch> {
    let mut wb = ignore::WalkBuilder::new(root);
    wb.hidden(false).git_ignore(true).git_global(true).git_exclude(true).require_git(false);
    wb.filter_entry(|e| e.file_name() != ".git" && e.file_name() != "node_modules");
    let mut out: Vec<FileMatch> = Vec::new();
    let mut seen = 0usize;
    for e in wb.build().flatten() {
        if !e.file_type().map(|t| t.is_file()).unwrap_or(false) { continue; }
        seen += 1;
        if seen > 200_000 { break; }
        let rel = match e.path().strip_prefix(root) { Ok(r) => r.to_string_lossy().replace('\\', "/"), Err(_) => continue };
        if let Some((score, positions)) = fuzzy(query, &rel) {
            out.push(FileMatch { path: rel, score, positions });
        }
    }
    out.sort_by(|a, b| b.score.cmp(&a.score).then(a.path.len().cmp(&b.path.len())));
    out.truncate(limit);
    out
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrepMatch {
    pub path: String,
    pub line: u32,
    pub text: String,
}

pub fn grep(root: &Path, query: &str, limit: usize) -> Result<Vec<GrepMatch>> {
    if query.trim().is_empty() { return Ok(vec![]); }
    let o = crate::runner::git(root, &["grep", "-n", "-I", "-i", "-F", "--no-color", "-e", query])?;
    let mut res = Vec::new();
    for l in o.stdout.lines().take(limit) {
        let mut p = l.splitn(3, ':');
        if let (Some(f), Some(n), Some(t)) = (p.next(), p.next(), p.next()) {
            res.push(GrepMatch { path: f.into(), line: n.parse().unwrap_or(0), text: t.chars().take(300).collect() });
        }
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn join_is_safe() {
        let r = Path::new("C:/repo");
        assert!(safe_join(r, "a/b.txt").is_ok());
        assert!(safe_join(r, "../x").is_err());
        assert!(safe_join(r, "a/../../x").is_err());
    }
    #[test]
    fn fuzzy_ranks_filename() {
        let a = fuzzy("main", "src/main.rs").unwrap().0;
        let b = fuzzy("main", "src/domain/a/in.rs").unwrap().0;
        assert!(a > b);
        assert!(fuzzy("zzz", "src/main.rs").is_none());
    }
}
