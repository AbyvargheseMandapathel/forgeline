import { Channel, invoke } from "@tauri-apps/api/core";
import type * as T from "@/types";

/** Errors from Rust arrive as `{code, message}`; normalise anything thrown into an Error. */
export class IpcError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function call<R>(cmd: string, args?: Record<string, unknown>): Promise<R> {
  try {
    return await invoke<R>(cmd, args);
  } catch (e) {
    if (e && typeof e === "object" && "message" in e) {
      const o = e as { code?: string; message: string };
      throw new IpcError(o.code ?? "error", o.message);
    }
    throw new IpcError("error", String(e));
  }
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const api = {
  // projects
  projectList: () => call<T.Project[]>("project_list"),
  projectAdd: (path: string) => call<T.Project>("project_add", { path }),
  projectClone: (url: string, parent: string, name?: string) => call<T.Project>("project_clone", { url, parent, name }),
  projectInit: (path: string) => call<T.Project>("project_init", { path }),
  projectUpdate: (project: T.Project) => call<void>("project_update", { project }),
  projectRemove: (id: string, deleteWorktrees: boolean) => call<void>("project_remove", { id, deleteWorktrees }),
  projectReorder: (ids: string[]) => call<void>("project_reorder", { ids }),
  projectConfig: (id: string) => call<T.ProjectConfig>("project_config", { id }),
  projectSync: (id: string) => call<number>("project_sync", { id }),
  projectBranches: (id: string) => call<T.Branch[]>("project_branches", { id }),
  repoInspect: (path: string) => call<T.RepoInfo>("repo_inspect", { path }),

  // workspaces
  workspaceList: (includeArchived = false) => call<T.Workspace[]>("workspace_list", { includeArchived }),
  workspaceCreate: (req: T.CreateWorkspaceReq) => call<T.CreatedWorkspace>("workspace_create", { req }),
  workspaceDelete: (id: string, opts: { deleteBranch: boolean; force: boolean; runTeardown: boolean }) =>
    call<string[]>("workspace_delete", { req: { id, ...opts } }),
  workspaceArchive: (id: string, archived: boolean) => call<void>("workspace_archive", { id, archived }),
  workspaceRename: (id: string, name: string, branch?: string) => call<T.Workspace>("workspace_rename", { id, name, branch }),
  workspaceUpdate: (workspace: T.Workspace) => call<void>("workspace_update", { workspace }),
  workspaceTouch: (id: string) => call<void>("workspace_touch", { id }),
  workspaceReorder: (ids: string[]) => call<void>("workspace_reorder", { ids }),
  workspaceMissing: () => call<string[]>("workspace_missing"),
  workspaceWatch: (ids: string[]) => call<void>("workspace_watch", { ids }),

  // terminals
  terminalSpawn: (req: T.SpawnReq) => call<T.TerminalInfo>("terminal_spawn", { req }),
  terminalAttach: (id: string, channel: Channel<ArrayBuffer>) => call<T.TerminalInfo>("terminal_attach", { id, channel }),
  terminalDetach: (id: string) => call<void>("terminal_detach", { id }),
  terminalWrite: (id: string, data: string) => call<void>("terminal_write", { id, data }),
  terminalResize: (id: string, cols: number, rows: number) => call<void>("terminal_resize", { id, cols, rows }),
  terminalKill: (id: string) => call<void>("terminal_kill", { id }),
  terminalList: () => call<T.TerminalInfo[]>("terminal_list"),
  terminalTitle: (id: string, title: string) => call<void>("terminal_title", { id, title }),
  terminalAck: (id: string) => call<void>("terminal_ack", { id }),
  shellList: () => call<T.ShellInfo[]>("shell_list"),

  // git
  gitStatus: (workspaceId: string) => call<T.RepoStatus>("git_status", { workspaceId }),
  gitBranchChanges: (workspaceId: string) => call<T.BranchDiffFile[]>("git_branch_changes", { workspaceId }),
  gitDiff: (workspaceId: string, path: string, target: T.DiffTarget, untracked: boolean, context?: number) =>
    call<T.FileDiff>("git_diff", { workspaceId, path, target, untracked, context }),
  gitStage: (workspaceId: string, paths: string[]) => call<void>("git_stage", { workspaceId, paths }),
  gitUnstage: (workspaceId: string, paths: string[]) => call<void>("git_unstage", { workspaceId, paths }),
  gitStageAll: (workspaceId: string) => call<void>("git_stage_all", { workspaceId }),
  gitUnstageAll: (workspaceId: string) => call<void>("git_unstage_all", { workspaceId }),
  gitDiscard: (workspaceId: string, tracked: string[], untracked: string[]) => call<void>("git_discard", { workspaceId, tracked, untracked }),
  gitApplyHunk: (workspaceId: string, path: string, hunk: number, action: "stage" | "unstage" | "discard", lines?: number[]) =>
    call<void>("git_apply_hunk", { workspaceId, path, hunk, lines, action }),
  gitCommit: (workspaceId: string, message: string, amend: boolean, stageAll: boolean) => call<string>("git_commit", { workspaceId, message, amend, stageAll }),
  gitPush: (workspaceId: string, force = false) => call<string>("git_push", { workspaceId, force }),
  gitPull: (workspaceId: string, rebase = false) => call<string>("git_pull", { workspaceId, rebase }),
  gitFetch: (workspaceId: string) => call<void>("git_fetch", { workspaceId }),
  gitIntegrate: (workspaceId: string, rebase: boolean) => call<string>("git_integrate", { workspaceId, rebase }),
  gitAbort: (workspaceId: string) => call<void>("git_abort", { workspaceId }),
  gitLog: (workspaceId: string, limit: number, branchOnly: boolean) => call<T.LogEntry[]>("git_log", { workspaceId, limit, branchOnly }),
  gitBranches: (workspaceId: string) => call<T.Branch[]>("git_branches", { workspaceId }),
  gitCheckout: (workspaceId: string, branch: string) => call<void>("git_checkout", { workspaceId, branch }),
  gitSetBase: (workspaceId: string, base: string) => call<void>("git_set_base", { workspaceId, base }),
  gitStash: (workspaceId: string, pop: boolean) => call<void>("git_stash", { workspaceId, pop }),

  // files
  fsList: (workspaceId: string, dir: string) => call<T.DirEntry[]>("fs_list", { workspaceId, dir }),
  fsRead: (workspaceId: string, path: string) => call<T.FileContent>("fs_read", { workspaceId, path }),
  fsWrite: (workspaceId: string, path: string, content: string, expectedMtime?: number) =>
    call<number>("fs_write", { workspaceId, path, content, expectedMtime }),
  fsCreate: (workspaceId: string, path: string, dir: boolean) => call<void>("fs_create", { workspaceId, path, dir }),
  fsRename: (workspaceId: string, from: string, to: string) => call<void>("fs_rename", { workspaceId, from, to }),
  fsDelete: (workspaceId: string, path: string) => call<void>("fs_delete", { workspaceId, path }),
  fsSearch: (workspaceId: string, query: string, limit?: number) => call<T.FileMatch[]>("fs_search", { workspaceId, query, limit }),
  fsGrep: (workspaceId: string, query: string) => call<T.GrepMatch[]>("fs_grep", { workspaceId, query }),
  revealInExplorer: (workspaceId: string, path?: string) => call<void>("reveal_in_explorer", { workspaceId, path }),
  openInEditor: (workspaceId: string, path?: string, line?: number) => call<void>("open_in_editor", { workspaceId, path, line }),

  // agents & review
  presetList: () => call<T.AgentPreset[]>("preset_list"),
  presetUpsert: (preset: T.AgentPreset) => call<void>("preset_upsert", { preset }),
  presetDelete: (id: string) => call<void>("preset_delete", { id }),
  agentsInstalled: () => call<T.Installed[]>("agents_installed"),
  agentStatusSnapshot: () => call<T.AgentEvent[]>("agent_status_snapshot"),
  commentList: (workspaceId: string) => call<T.ReviewComment[]>("comment_list", { workspaceId }),
  commentAdd: (workspaceId: string, file: string, line: number, side: "old" | "new", text: string) =>
    call<T.ReviewComment>("comment_add", { workspaceId, file, line, side, text }),
  commentUpdate: (id: string, text?: string, resolved?: boolean) => call<void>("comment_update", { id, text, resolved }),
  commentDelete: (id: string) => call<void>("comment_delete", { id }),
  commentClear: (workspaceId: string, resolvedOnly: boolean) => call<void>("comment_clear", { workspaceId, resolvedOnly }),

  // automations
  automationList: () => call<T.Automation[]>("automation_list"),
  automationSave: (automation: T.Automation) => call<T.Automation>("automation_save", { automation }),
  automationDelete: (id: string) => call<void>("automation_delete", { id }),
  automationRunNow: (id: string) => call<T.AutomationRun>("automation_run_now", { id }),
  automationRuns: (id: string) => call<T.AutomationRun[]>("automation_runs", { id }),
  cronPreview: (expr: string) => call<T.CronPreview>("cron_preview", { expr }),

  // github
  ghStatus: () => call<T.GhStatus>("gh_status"),
  ghPrGet: (workspaceId: string) => call<T.PrInfo | null>("gh_pr_get", { workspaceId }),
  ghPrCreate: (workspaceId: string, title: string, body: string, draft: boolean) => call<string>("gh_pr_create", { workspaceId, title, body, draft }),
  ghPrMerge: (workspaceId: string, method: string, deleteBranch: boolean, auto: boolean) =>
    call<string>("gh_pr_merge", { workspaceId, method, deleteBranch, auto }),
  ghPrReady: (workspaceId: string) => call<void>("gh_pr_ready", { workspaceId }),
  ghPrClose: (workspaceId: string) => call<void>("gh_pr_close", { workspaceId }),
  ghPrComments: (workspaceId: string) => call<T.PrComment[]>("gh_pr_comments", { workspaceId }),
  ghPrList: (projectId: string) => call<T.PrSummary[]>("gh_pr_list", { projectId }),

  // settings / system
  settingsGet: () => call<T.Settings>("settings_get"),
  settingsSet: (settings: T.Settings) => call<T.Settings>("settings_set", { settings }),
  kvGet: (key: string) => call<string | null>("kv_get", { key }),
  kvSet: (key: string, value: string) => call<void>("kv_set", { key, value }),
  kvDelete: (key: string) => call<void>("kv_delete", { key }),
  appInfo: () => call<T.AppInfo>("app_info"),
  portsNow: () => call<T.DetectedPort[]>("ports_now"),
  killPortProcess: (pid: number) => call<void>("kill_port_process", { pid }),
  showMainWindow: () => call<void>("show_main_window"),
  quitApp: () => call<void>("quit_app"),
};

export { Channel };
