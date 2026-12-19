use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub color: String,
    pub default_branch: String,
    pub remote_url: Option<String>,
    /// Where new worktrees are created. `None` = `<repo>/../.forgeline-worktrees/<project>`.
    pub worktree_root: Option<String>,
    pub sort_order: i64,
    pub collapsed: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WorkspaceKind {
    /// The repository's own checkout.
    Main,
    /// A linked `git worktree`.
    Worktree,
}

impl WorkspaceKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            WorkspaceKind::Main => "main",
            WorkspaceKind::Worktree => "worktree",
        }
    }
    pub fn parse(s: &str) -> Self {
        if s == "main" { WorkspaceKind::Main } else { WorkspaceKind::Worktree }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub branch: String,
    pub base_branch: String,
    pub path: String,
    pub kind: WorkspaceKind,
    pub pinned: bool,
    pub archived_at: Option<i64>,
    pub sort_order: i64,
    pub created_at: i64,
    pub last_opened_at: i64,
    /// Free-form note / task description shown in the sidebar.
    pub note: Option<String>,
    /// Pull request number if one is known.
    pub pr_number: Option<i64>,
}

/// A terminal-launchable coding agent (Claude Code, Codex, ...).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentPreset {
    pub id: String,
    pub name: String,
    /// Executable / shell command line, e.g. `claude`.
    pub command: String,
    /// Extra arguments appended to the command.
    pub args: String,
    /// How the initial prompt is passed.
    pub prompt_mode: PromptMode,
    /// Flag placed before the prompt in `Arg` mode (e.g. `--prompt`); empty for positional.
    #[serde(default)]
    pub prompt_flag: String,
    /// Icon key understood by the UI.
    pub icon: String,
    pub color: String,
    pub builtin: bool,
    pub enabled: bool,
    /// Which hook protocol this agent speaks for status reporting.
    pub hook: HookKind,
    #[serde(default)]
    pub env: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PromptMode {
    /// Prompt is an argument: `claude "prompt"`.
    Arg,
    /// Prompt typed into stdin after the agent boots.
    Stdin,
    /// No prompt support.
    None,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HookKind {
    Claude,
    Codex,
    None,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum AgentStatus {
    #[default]
    Idle,
    Working,
    /// Waiting on the user (permission prompt / question).
    Attention,
    /// Finished a turn; user hasn't looked yet.
    Review,
    Exited,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentEvent {
    pub pane_id: String,
    pub workspace_id: String,
    pub status: AgentStatus,
    pub agent: Option<String>,
    pub message: Option<String>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewComment {
    pub id: String,
    pub workspace_id: String,
    pub file: String,
    pub line: i64,
    pub side: String,
    pub text: String,
    pub resolved: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Automation {
    pub id: String,
    pub name: String,
    pub project_id: String,
    pub agent_id: String,
    pub prompt: String,
    /// Standard 5-field cron expression (local time).
    pub cron: String,
    pub enabled: bool,
    pub last_run_at: Option<i64>,
    pub next_run_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRun {
    pub id: String,
    pub automation_id: String,
    pub workspace_id: Option<String>,
    pub started_at: i64,
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPort {
    pub port: u16,
    pub pid: u32,
    pub process: String,
    pub workspace_id: Option<String>,
    pub pane_id: Option<String>,
    pub address: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
    pub id: String,
    pub workspace_id: String,
    pub title: String,
    pub shell: String,
    pub pid: Option<u32>,
    pub cols: u16,
    pub rows: u16,
    pub alive: bool,
    pub exit_code: Option<i32>,
    pub agent_id: Option<String>,
    pub created_at: i64,
}

/// Per-repo `.forgeline/config.json` (same shape as upstream Forgeline).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectConfig {
    #[serde(default)]
    pub setup: Vec<String>,
    #[serde(default)]
    pub teardown: Vec<String>,
    #[serde(default)]
    pub run: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSample {
    pub workspace_id: String,
    pub cpu: f32,
    pub memory_bytes: u64,
    pub processes: u32,
}
