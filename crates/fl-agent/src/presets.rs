use fl_core::{AgentPreset, HookKind, PromptMode};
use std::collections::BTreeMap;

#[allow(clippy::too_many_arguments)]
fn p(id: &str, name: &str, cmd: &str, args: &str, mode: PromptMode, flag: &str, color: &str, hook: HookKind) -> AgentPreset {
    AgentPreset {
        id: id.into(),
        name: name.into(),
        command: cmd.into(),
        args: args.into(),
        prompt_mode: mode,
        prompt_flag: flag.into(),
        icon: id.into(),
        color: color.into(),
        builtin: true,
        enabled: true,
        hook,
        env: BTreeMap::new(),
    }
}

pub fn builtin() -> Vec<AgentPreset> {
    vec![
        p("claude", "Claude Code", "claude", "", PromptMode::Arg, "", "#d97757", HookKind::Claude),
        p("codex", "Codex", "codex", "", PromptMode::Arg, "", "#10a37f", HookKind::Codex),
        p("opencode", "OpenCode", "opencode", "", PromptMode::Arg, "--prompt", "#3b82f6", HookKind::None),
        p("gemini", "Gemini CLI", "gemini", "", PromptMode::Arg, "-i", "#8ab4f8", HookKind::None),
        p("cursor", "Cursor Agent", "cursor-agent", "", PromptMode::Arg, "", "#a1a1aa", HookKind::None),
        p("amp", "Amp", "amp", "", PromptMode::Stdin, "", "#f43f5e", HookKind::None),
        p("copilot", "GitHub Copilot", "copilot", "", PromptMode::Arg, "-i", "#8b5cf6", HookKind::None),
        p("aider", "Aider", "aider", "", PromptMode::Stdin, "", "#22c55e", HookKind::None),
    ]
}

/// A resolved launch: the command line to type into the shell, and (optionally) a prompt to
/// paste after the agent boots when it can't be passed safely as an argument.
#[derive(Debug, Clone, PartialEq)]
pub struct Launch {
    pub command: String,
    pub deferred_prompt: Option<String>,
}

pub struct LaunchCtx<'a> {
    pub shell_id: &'a str,
    /// Extra arguments to inject for hook-capable agents (settings file, notify command).
    pub hook_args: &'a [String],
}

pub fn quote_arg(shell_id: &str, s: &str) -> String {
    match shell_id {
        "cmd" => format!("\"{}\"", s.replace('"', "\\\"").replace('%', "%%")),
        "pwsh" | "powershell" => format!("'{}'", s.replace('\'', "''")),
        _ => format!("'{}'", s.replace('\'', "'\\''")),
    }
}

pub fn build_launch(preset: &AgentPreset, prompt: Option<&str>, ctx: &LaunchCtx) -> Launch {
    let mut cmd = preset.command.trim().to_string();
    for a in ctx.hook_args {
        cmd.push(' ');
        cmd.push_str(a);
    }
    if !preset.args.trim().is_empty() {
        cmd.push(' ');
        cmd.push_str(preset.args.trim());
    }
    let prompt = prompt.map(str::trim).filter(|s| !s.is_empty());
    let Some(prompt) = prompt else {
        return Launch { command: cmd, deferred_prompt: None };
    };
    let multiline = prompt.contains('\n') || prompt.contains('\r');
    // cmd.exe cannot carry multi-line args; very long prompts risk the line-length limit.
    let unsafe_inline = prompt.len() > 4000 || (multiline && ctx.shell_id == "cmd");
    match preset.prompt_mode {
        PromptMode::Arg if !unsafe_inline => {
            if !preset.prompt_flag.is_empty() {
                cmd.push(' ');
                cmd.push_str(&preset.prompt_flag);
            }
            cmd.push(' ');
            cmd.push_str(&quote_arg(ctx.shell_id, prompt));
            Launch { command: cmd, deferred_prompt: None }
        }
        PromptMode::None => Launch { command: cmd, deferred_prompt: None },
        _ => Launch { command: cmd, deferred_prompt: Some(prompt.to_string()) },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn claude() -> AgentPreset { builtin().remove(0) }

    #[test]
    fn inline_prompt_quoting() {
        let l = build_launch(&claude(), Some("fix it's bug"), &LaunchCtx { shell_id: "pwsh", hook_args: &[] });
        assert_eq!(l.command, "claude 'fix it''s bug'");
        let l = build_launch(&claude(), Some("say \"hi\""), &LaunchCtx { shell_id: "cmd", hook_args: &[] });
        assert_eq!(l.command, "claude \"say \\\"hi\\\"\"");
    }
    #[test]
    fn multiline_cmd_defers() {
        let l = build_launch(&claude(), Some("a\nb"), &LaunchCtx { shell_id: "cmd", hook_args: &[] });
        assert_eq!(l.command, "claude");
        assert_eq!(l.deferred_prompt.as_deref(), Some("a\nb"));
        let l = build_launch(&claude(), Some("a\nb"), &LaunchCtx { shell_id: "pwsh", hook_args: &[] });
        assert!(l.deferred_prompt.is_none());
    }
    #[test]
    fn hook_args_and_flag() {
        let oc = builtin().into_iter().find(|p| p.id == "opencode").unwrap();
        let l = build_launch(&oc, Some("go"), &LaunchCtx { shell_id: "gitbash", hook_args: &["--x".into()] });
        assert_eq!(l.command, "opencode --x --prompt 'go'");
    }
}
