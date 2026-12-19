//! GitHub integration through the `gh` CLI (no tokens handled by us).
use crate::runner::run_tool;
use fl_core::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GhStatus {
    pub installed: bool,
    pub authenticated: bool,
    pub user: Option<String>,
}

pub fn status(cwd: &Path) -> GhStatus {
    match run_tool("gh", cwd, &["auth", "status", "--hostname", "github.com"]) {
        Err(_) => GhStatus { installed: false, authenticated: false, user: None },
        Ok(o) => {
            let text = format!("{}{}", o.stdout, o.stderr);
            let user = text.split("account ").nth(1).and_then(|s| s.split_whitespace().next()).map(|s| s.to_string());
            GhStatus { installed: true, authenticated: o.code == 0, user }
        }
    }
}

fn ok(cwd: &Path, args: &[&str]) -> Result<String> {
    let o = run_tool("gh", cwd, args)?;
    if o.code == 0 { Ok(o.stdout) } else { Err(Error::Msg(o.stderr.trim().to_string())) }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub name: String,
    pub state: String,
    pub link: Option<String>,
    pub workflow: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrInfo {
    pub number: i64,
    pub title: String,
    pub url: String,
    pub state: String,
    pub is_draft: bool,
    pub head: String,
    pub base: String,
    pub mergeable: String,
    pub review_decision: Option<String>,
    pub additions: i64,
    pub deletions: i64,
    pub checks: Vec<Check>,
    pub body: String,
}

const FIELDS: &str = "number,title,url,state,isDraft,headRefName,baseRefName,mergeable,reviewDecision,additions,deletions,statusCheckRollup,body";

pub fn pr_for_branch(cwd: &Path) -> Result<Option<PrInfo>> {
    let o = run_tool("gh", cwd, &["pr", "view", "--json", FIELDS])?;
    if o.code != 0 {
        let e = o.stderr.to_lowercase();
        if e.contains("no pull requests found") || e.contains("no open pull requests") { return Ok(None); }
        return Err(Error::Msg(o.stderr.trim().to_string()));
    }
    let v: Value = serde_json::from_str(&o.stdout)?;
    Ok(Some(parse_pr(&v)))
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

fn parse_pr(v: &Value) -> PrInfo {
    let checks = v.get("statusCheckRollup").and_then(|c| c.as_array()).map(|arr| {
        arr.iter().map(|c| {
            // CheckRun has status/conclusion; StatusContext has state.
            let state = if let Some(st) = c.get("state").and_then(|x| x.as_str()) {
                st.to_lowercase()
            } else {
                let status = c.get("status").and_then(|x| x.as_str()).unwrap_or("");
                let concl = c.get("conclusion").and_then(|x| x.as_str()).unwrap_or("");
                if status != "COMPLETED" { "pending".to_string() } else { concl.to_lowercase() }
            };
            Check {
                name: c.get("name").or_else(|| c.get("context")).and_then(|x| x.as_str()).unwrap_or("check").to_string(),
                state,
                link: c.get("detailsUrl").or_else(|| c.get("targetUrl")).and_then(|x| x.as_str()).map(|x| x.to_string()),
                workflow: c.get("workflowName").and_then(|x| x.as_str()).map(|x| x.to_string()),
            }
        }).collect()
    }).unwrap_or_default();
    PrInfo {
        number: v.get("number").and_then(|x| x.as_i64()).unwrap_or(0),
        title: s(v, "title"), url: s(v, "url"), state: s(v, "state"),
        is_draft: v.get("isDraft").and_then(|x| x.as_bool()).unwrap_or(false),
        head: s(v, "headRefName"), base: s(v, "baseRefName"), mergeable: s(v, "mergeable"),
        review_decision: v.get("reviewDecision").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(|x| x.to_string()),
        additions: v.get("additions").and_then(|x| x.as_i64()).unwrap_or(0),
        deletions: v.get("deletions").and_then(|x| x.as_i64()).unwrap_or(0),
        checks, body: s(v, "body"),
    }
}

pub fn pr_create(cwd: &Path, title: &str, body: &str, base: Option<&str>, draft: bool) -> Result<String> {
    let mut args = vec!["pr", "create", "--title", title, "--body", body];
    if let Some(b) = base { args.extend(["--base", b]); }
    if draft { args.push("--draft"); }
    Ok(ok(cwd, &args)?.trim().to_string())
}

pub fn pr_merge(cwd: &Path, method: &str, delete_branch: bool, auto: bool) -> Result<String> {
    let flag = match method { "squash" => "--squash", "rebase" => "--rebase", _ => "--merge" };
    let mut args = vec!["pr", "merge", flag];
    if delete_branch { args.push("--delete-branch"); }
    if auto { args.push("--auto"); }
    ok(cwd, &args)
}

pub fn pr_ready(cwd: &Path) -> Result<()> { ok(cwd, &["pr", "ready"]).map(|_| ()) }
pub fn pr_close(cwd: &Path) -> Result<()> { ok(cwd, &["pr", "close"]).map(|_| ()) }
pub fn pr_checkout(cwd: &Path, number: i64) -> Result<()> { ok(cwd, &["pr", "checkout", &number.to_string()]).map(|_| ()) }

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrSummary {
    pub number: i64,
    pub title: String,
    pub url: String,
    pub head: String,
    pub author: String,
    pub is_draft: bool,
}

pub fn pr_list(cwd: &Path) -> Result<Vec<PrSummary>> {
    let out = ok(cwd, &["pr", "list", "--limit", "50", "--json", "number,title,url,headRefName,author,isDraft"])?;
    let v: Value = serde_json::from_str(&out)?;
    Ok(v.as_array().map(|a| a.iter().map(|p| PrSummary {
        number: p.get("number").and_then(|x| x.as_i64()).unwrap_or(0),
        title: s(p, "title"), url: s(p, "url"), head: s(p, "headRefName"),
        author: p.get("author").and_then(|a| a.get("login")).and_then(|x| x.as_str()).unwrap_or("").to_string(),
        is_draft: p.get("isDraft").and_then(|x| x.as_bool()).unwrap_or(false),
    }).collect()).unwrap_or_default())
}

/// PR review comments + discussion, flattened for display / forwarding to an agent.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrComment {
    pub author: String,
    pub body: String,
    pub path: Option<String>,
    pub line: Option<i64>,
    pub url: String,
    pub created_at: String,
}

pub fn pr_comments(cwd: &Path) -> Result<Vec<PrComment>> {
    let out = ok(cwd, &["pr", "view", "--json", "comments,reviews"])?;
    let v: Value = serde_json::from_str(&out)?;
    let mut res = Vec::new();
    for key in ["comments", "reviews"] {
        if let Some(a) = v.get(key).and_then(|x| x.as_array()) {
            for c in a {
                let body = s(c, "body");
                if body.trim().is_empty() { continue; }
                res.push(PrComment {
                    author: c.get("author").and_then(|a| a.get("login")).and_then(|x| x.as_str()).unwrap_or("").to_string(),
                    body, path: None, line: None, url: s(c, "url"),
                    created_at: c.get("createdAt").or_else(|| c.get("submittedAt")).and_then(|x| x.as_str()).unwrap_or("").to_string(),
                });
            }
        }
    }
    res.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    Ok(res)
}
