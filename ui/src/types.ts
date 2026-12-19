// Mirrors the serde(camelCase) shapes emitted by the Rust backend.

export interface Project {
  id: string;
  name: string;
  path: string;
  color: string;
  defaultBranch: string;
  remoteUrl: string | null;
  worktreeRoot: string | null;
  sortOrder: number;
  collapsed: boolean;
  createdAt: number;
}

export type WorkspaceKind = "main" | "worktree";

export interface Workspace {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  path: string;
  kind: WorkspaceKind;
  pinned: boolean;
  archivedAt: number | null;
  sortOrder: number;
  createdAt: number;
  lastOpenedAt: number;
  note: string | null;
  prNumber: number | null;
}

export type PromptMode = "arg" | "stdin" | "none";
export type HookKind = "claude" | "codex" | "none";

export interface AgentPreset {
  id: string;
  name: string;
  command: string;
  args: string;
  promptMode: PromptMode;
  promptFlag: string;
  icon: string;
  color: string;
  builtin: boolean;
  enabled: boolean;
  hook: HookKind;
  env: Record<string, string>;
}

export type AgentStatus = "idle" | "working" | "attention" | "review" | "exited";

export interface AgentEvent {
  paneId: string;
  workspaceId: string;
  status: AgentStatus;
  agent: string | null;
  message: string | null;
  at: number;
}

export interface ReviewComment {
  id: string;
  workspaceId: string;
  file: string;
  line: number;
  side: "old" | "new";
  text: string;
  resolved: boolean;
  createdAt: number;
}

export interface Automation {
  id: string;
  name: string;
  projectId: string;
  agentId: string;
  prompt: string;
  cron: string;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
  createdAt: number;
}

export interface AutomationRun {
  id: string;
  automationId: string;
  workspaceId: string | null;
  startedAt: number;
  ok: boolean;
  message: string;
}

export interface DetectedPort {
  port: number;
  pid: number;
  process: string;
  workspaceId: string | null;
  paneId: string | null;
  address: string;
}

export interface ShellInfo {
  id: string;
  name: string;
  path: string;
  args: string[];
}

export interface TerminalInfo {
  id: string;
  workspaceId: string;
  title: string;
  shell: string;
  pid: number | null;
  cols: number;
  rows: number;
  alive: boolean;
  exitCode: number | null;
  agentId: string | null;
  createdAt: number;
}

export interface ProjectConfig {
  setup: string[];
  teardown: string[];
  run: string[];
}

export interface ResourceSample {
  workspaceId: string;
  cpu: number;
  memoryBytes: number;
  processes: number;
}

export interface TerminalSettings {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  cursorStyle: "bar" | "block" | "underline";
  cursorBlink: boolean;
  scrollback: number;
  copyOnSelect: boolean;
  gpu: boolean;
  bell: boolean;
}

export interface GitSettings {
  branchPrefix: string;
  autoFetch: boolean;
  runSetupScripts: boolean;
  copyEnvFiles: boolean;
  deleteBranchOnRemove: boolean;
}

export interface NotificationSettings {
  enabled: boolean;
  sound: boolean;
  soundName: string;
  onDone: boolean;
  onAttention: boolean;
  onlyWhenUnfocused: boolean;
  taskbarBadge: boolean;
}

export interface Settings {
  theme: string;
  accent: string;
  uiScale: number;
  sidebarWidth: number;
  rightPanelWidth: number;
  terminal: TerminalSettings;
  git: GitSettings;
  notifications: NotificationSettings;
  defaultAgent: string;
  defaultShell: string;
  hotkeys: Record<string, string>;
  confirmBeforeDelete: boolean;
  openInEditor: string;
  onboarded: boolean;
  minimizeToTray: boolean;
  launchAtLogin: boolean;
}

// ---- git ----
export interface FileChange {
  path: string;
  origPath: string | null;
  index: string;
  worktree: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
}

export interface RepoStatus {
  branch: string;
  head: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: FileChange[];
  detached: boolean;
}

export interface BranchDiffFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
}

export interface DiffLine {
  kind: "+" | "-" | " " | "\\";
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

export interface Hunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  oldPath: string;
  newPath: string;
  header: string;
  binary: boolean;
  newFile: boolean;
  deleted: boolean;
  additions: number;
  deletions: number;
  hunks: Hunk[];
  truncated: boolean;
}

export type DiffTarget = "unstaged" | "staged" | "branch";

export interface Branch {
  name: string;
  remote: boolean;
  current: boolean;
  inWorktree: string | null;
  date: number;
}

export interface LogEntry {
  hash: string;
  short: string;
  author: string;
  email: string;
  date: number;
  subject: string;
  body: string;
}

export interface DirEntry {
  name: string;
  path: string;
  dir: boolean;
  ignored: boolean;
}

export interface FileContent {
  path: string;
  content: string;
  binary: boolean;
  truncated: boolean;
  size: number;
  mtime: number;
}

export interface FileMatch {
  path: string;
  score: number;
  positions: number[];
}

export interface GrepMatch {
  path: string;
  line: number;
  text: string;
}

export interface GhStatus {
  installed: boolean;
  authenticated: boolean;
  user: string | null;
}

export interface Check {
  name: string;
  state: string;
  link: string | null;
  workflow: string | null;
}

export interface PrInfo {
  number: number;
  title: string;
  url: string;
  state: string;
  isDraft: boolean;
  head: string;
  base: string;
  mergeable: string;
  reviewDecision: string | null;
  additions: number;
  deletions: number;
  checks: Check[];
  body: string;
}

export interface PrSummary {
  number: number;
  title: string;
  url: string;
  head: string;
  author: string;
  isDraft: boolean;
}

export interface PrComment {
  author: string;
  body: string;
  path: string | null;
  line: number | null;
  url: string;
  createdAt: string;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  gitVersion: string | null;
  ghInstalled: boolean;
  controlPort: number;
  cliPath: string;
  cliAvailable: boolean;
  homeDir: string;
}

export interface Installed {
  id: string;
  installed: boolean;
  path: string | null;
}

export interface RepoInfo {
  root: string;
  name: string;
  branch: string;
  defaultBranch: string;
  remoteUrl: string | null;
}

export interface CreateWorkspaceReq {
  projectId: string;
  name?: string;
  branch?: string;
  baseBranch?: string;
  existingBranch?: boolean;
  agentId?: string;
  prompt?: string;
  runSetup?: boolean;
  note?: string;
}

export interface CreatedWorkspace {
  workspace: Workspace;
  terminals: TerminalInfo[];
  warnings: string[];
}

export interface SpawnReq {
  workspaceId: string;
  title?: string;
  shellId?: string;
  agentId?: string;
  prompt?: string;
  command?: string;
  cols?: number;
  rows?: number;
}

export interface CronPreview {
  valid: boolean;
  description: string;
  next: number[];
  error: string | null;
}

export interface AppError {
  code: string;
  message: string;
}
