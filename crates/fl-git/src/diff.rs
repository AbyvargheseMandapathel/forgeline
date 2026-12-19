use crate::runner::{git, git_ok};
use fl_core::{Error, Result};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    /// `+`, `-`, ` ` or `\` (no-newline marker).
    pub kind: char,
    pub old_no: Option<u32>,
    pub new_no: Option<u32>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub old_path: String,
    pub new_path: String,
    /// Raw lines before the first hunk (`diff --git`, `index`, `---`, `+++`), newline-terminated.
    pub header: String,
    pub binary: bool,
    pub new_file: bool,
    pub deleted: bool,
    pub additions: u32,
    pub deletions: u32,
    pub hunks: Vec<Hunk>,
    pub truncated: bool,
}

const MAX_DIFF_LINES: usize = 20_000;

/// Parse unified diff text (as produced by `git diff`) into structured files.
pub fn parse(text: &str) -> Vec<FileDiff> {
    let mut files: Vec<FileDiff> = Vec::new();
    let mut cur: Option<FileDiff> = None;
    let mut hunk: Option<Hunk> = None;
    let (mut o, mut n) = (0u32, 0u32);
    let mut total = 0usize;

    fn flush_hunk(cur: &mut Option<FileDiff>, hunk: &mut Option<Hunk>) {
        if let (Some(f), Some(h)) = (cur.as_mut(), hunk.take()) {
            f.hunks.push(h);
        }
    }

    for raw in text.split('\n') {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        if let Some(rest) = line.strip_prefix("diff --git ") {
            flush_hunk(&mut cur, &mut hunk);
            if let Some(f) = cur.take() {
                files.push(f);
            }
            let (a, b) = split_git_header(rest);
            cur = Some(FileDiff {
                old_path: a.clone(),
                new_path: b,
                header: format!("{raw}\n"),
                ..Default::default()
            });
            continue;
        }
        let Some(f) = cur.as_mut() else { continue };
        if hunk.is_none() {
            // Still in the header.
            if let Some(p) = line.strip_prefix("--- ") {
                f.header.push_str(raw);
                f.header.push('\n');
                if p != "/dev/null" { f.old_path = p.strip_prefix("a/").unwrap_or(p).to_string(); }
                continue;
            }
            if let Some(p) = line.strip_prefix("+++ ") {
                f.header.push_str(raw);
                f.header.push('\n');
                if p != "/dev/null" { f.new_path = p.strip_prefix("b/").unwrap_or(p).to_string(); }
                continue;
            }
            if line.starts_with("new file mode") { f.new_file = true; }
            if line.starts_with("deleted file mode") { f.deleted = true; }
            if line.starts_with("Binary files") || line.starts_with("GIT binary patch") { f.binary = true; }
        }
        if line.starts_with("@@") {
            flush_hunk(&mut cur, &mut hunk);
            if let Some((os, ol, ns, nl)) = parse_hunk_header(line) {
                o = os;
                n = ns;
                hunk = Some(Hunk { header: line.to_string(), old_start: os, old_lines: ol, new_start: ns, new_lines: nl, lines: vec![] });
            }
            continue;
        }
        if let Some(h) = hunk.as_mut() {
            if total >= MAX_DIFF_LINES {
                if let Some(f) = cur.as_mut() { f.truncated = true; }
                continue;
            }
            let f = cur.as_mut().unwrap();
            let (kind, text) = match line.chars().next() {
                Some('+') => ('+', &line[1..]),
                Some('-') => ('-', &line[1..]),
                Some('\\') => ('\\', line),
                Some(' ') => (' ', &line[1..]),
                None => {
                    // trailing empty record after final newline
                    if raw.is_empty() { continue; }
                    (' ', "")
                }
                _ => continue,
            };
            total += 1;
            let dl = match kind {
                '+' => { f.additions += 1; n += 1; DiffLine { kind, old_no: None, new_no: Some(n - 1), text: text.into() } }
                '-' => { f.deletions += 1; o += 1; DiffLine { kind, old_no: Some(o - 1), new_no: None, text: text.into() } }
                ' ' => { o += 1; n += 1; DiffLine { kind, old_no: Some(o - 1), new_no: Some(n - 1), text: text.into() } }
                _ => DiffLine { kind, old_no: None, new_no: None, text: text.into() },
            };
            h.lines.push(dl);
        }
    }
    flush_hunk(&mut cur, &mut hunk);
    if let Some(f) = cur.take() {
        files.push(f);
    }
    files
}

fn split_git_header(rest: &str) -> (String, String) {
    // "a/path b/path" — paths may contain spaces; split at " b/" closest to the middle.
    if let Some(stripped) = rest.strip_prefix("a/") {
        let mut best: Option<usize> = None;
        for (i, _) in stripped.match_indices(" b/") {
            best = Some(i);
            let (l, r) = (&stripped[..i], &stripped[i + 3..]);
            if l == r { break; }
        }
        if let Some(i) = best {
            return (stripped[..i].to_string(), stripped[i + 3..].to_string());
        }
    }
    (rest.to_string(), rest.to_string())
}

fn parse_hunk_header(h: &str) -> Option<(u32, u32, u32, u32)> {
    // @@ -a,b +c,d @@
    let body = h.strip_prefix("@@ ")?;
    let end = body.find(" @@")?;
    let mut parts = body[..end].split(' ');
    let old = parts.next()?.strip_prefix('-')?;
    let new = parts.next()?.strip_prefix('+')?;
    let pr = |s: &str| -> Option<(u32, u32)> {
        let mut p = s.split(',');
        let a = p.next()?.parse().ok()?;
        let b = p.next().map(|x| x.parse().unwrap_or(1)).unwrap_or(1);
        Some((a, b))
    };
    let (os, ol) = pr(old)?;
    let (ns, nl) = pr(new)?;
    Some((os, ol, ns, nl))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffTarget<'a> {
    /// Working tree vs index.
    Unstaged,
    /// Index vs HEAD.
    Staged,
    /// HEAD vs merge-base with the given base.
    Branch(&'a str),
}

pub fn file_diff(repo: impl AsRef<Path>, path: &str, target: DiffTarget, untracked: bool, context: u32) -> Result<FileDiff> {
    let repo = repo.as_ref();
    let ctx = format!("-U{context}");
    let out = if untracked {
        let o = git(repo, &["diff", "--no-index", "--no-color", &ctx, "--", "/dev/null", path])?;
        if o.code > 1 { return Err(Error::Git(o.stderr)); }
        o.stdout
    } else {
        match target {
            DiffTarget::Unstaged => git_ok(repo, &["diff", "--no-color", &ctx, "--", path])?,
            DiffTarget::Staged => git_ok(repo, &["diff", "--cached", "--no-color", &ctx, "--", path])?,
            DiffTarget::Branch(base) => {
                let range = format!("{base}...HEAD");
                git_ok(repo, &["diff", "--no-color", &ctx, &range, "--", path])?
            }
        }
    };
    let mut files = parse(&out);
    Ok(files.pop().unwrap_or_else(|| FileDiff { old_path: path.into(), new_path: path.into(), ..Default::default() }))
}

/// Build a patch applying only the selected lines of one hunk (indices into `hunk.lines`).
/// For staging use `reverse = false`; for unstaging apply the result with `git apply -R --cached`.
pub fn partial_patch(file: &FileDiff, hunk_idx: usize, selected: &[usize], reverse: bool) -> Result<String> {
    let h = file.hunks.get(hunk_idx).ok_or_else(|| Error::Invalid("hunk index out of range".into()))?;
    let sel: std::collections::HashSet<usize> = selected.iter().copied().collect();
    let mut body = String::new();
    let (mut old_count, mut new_count) = (0u32, 0u32);
    for (i, l) in h.lines.iter().enumerate() {
        match l.kind {
            ' ' => { body.push_str(&format!(" {}\n", l.text)); old_count += 1; new_count += 1; }
            '+' => {
                if sel.contains(&i) { body.push_str(&format!("+{}\n", l.text)); new_count += 1; }
                else if reverse { body.push_str(&format!(" {}\n", l.text)); old_count += 1; new_count += 1; }
            }
            '-' => {
                if sel.contains(&i) { body.push_str(&format!("-{}\n", l.text)); old_count += 1; }
                else if !reverse { body.push_str(&format!(" {}\n", l.text)); old_count += 1; new_count += 1; }
            }
            _ => { body.push_str(&format!("{}\n", l.text)); }
        }
    }
    if !h.lines.iter().enumerate().any(|(i, l)| sel.contains(&i) && (l.kind == '+' || l.kind == '-')) {
        return Err(Error::Invalid("no changed lines selected".into()));
    }
    Ok(format!("{}@@ -{},{} +{},{} @@\n{}", file.header, h.old_start, old_count, h.new_start, new_count, body))
}

pub fn full_hunk_patch(file: &FileDiff, hunk_idx: usize) -> Result<String> {
    let h = file.hunks.get(hunk_idx).ok_or_else(|| Error::Invalid("hunk index out of range".into()))?;
    let mut s = format!("{}{}\n", file.header, h.header);
    for l in &h.lines {
        match l.kind {
            '\\' => s.push_str(&format!("{}\n", l.text)),
            k => s.push_str(&format!("{k}{}\n", l.text)),
        }
    }
    Ok(s)
}

pub fn apply_patch(repo: impl AsRef<Path>, patch: &str, cached: bool, reverse: bool) -> Result<()> {
    let mut args = vec!["apply", "--recount", "--whitespace=nowarn"];
    if cached { args.push("--cached"); }
    if reverse { args.push("-R"); }
    crate::runner::git_with_input(repo, &args, patch).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    const D: &str = "diff --git a/a.txt b/a.txt\nindex 1..2 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+extra\n three\n";
    #[test]
    fn parse_basic() {
        let f = parse(D);
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].additions, 2);
        assert_eq!(f[0].deletions, 1);
        let h = &f[0].hunks[0];
        assert_eq!(h.lines.len(), 5);
        assert_eq!(h.lines[1].old_no, Some(2));
        assert_eq!(h.lines[2].new_no, Some(2));
    }
    #[test]
    fn partial_stage_only_selected() {
        let f = &parse(D)[0];
        // select only the "+extra" line (index 3)
        let p = partial_patch(f, 0, &[3], false).unwrap();
        assert!(p.contains("+extra"));
        assert!(!p.contains("+TWO"));
        assert!(p.contains(" two\n")); // unselected removal becomes context
        assert!(p.contains("@@ -1,3 +1,4 @@"));
    }
    #[test]
    fn roundtrip_hunk() {
        let f = &parse(D)[0];
        let p = full_hunk_patch(f, 0).unwrap();
        assert!(p.ends_with(" three\n"));
        assert!(p.starts_with("diff --git"));
    }
}
