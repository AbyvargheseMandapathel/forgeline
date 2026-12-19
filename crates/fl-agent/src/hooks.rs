//! Files that let agents report status back to Forgeline: hook settings and the CLI shim directory.
use fl_core::{AgentPreset, HookKind, Result};
use serde_json::json;
use std::path::{Path, PathBuf};

pub struct HookPaths {
    pub dir: PathBuf,
    pub cli: PathBuf,
}

fn fwd(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

/// Write `claude-settings.json` into `dir`, wiring Claude Code lifecycle hooks to `forgeline hook`.
pub fn write_claude_settings(paths: &HookPaths) -> Result<PathBuf> {
    std::fs::create_dir_all(&paths.dir)?;
    let exe = fwd(&paths.cli);
    let mk = |ev: &str| json!([{ "hooks": [{ "type": "command", "command": format!("\"{exe}\" hook claude {ev}") }] }]);
    let settings = json!({
        "hooks": {
            "UserPromptSubmit": mk("UserPromptSubmit"),
            "PreToolUse": mk("PreToolUse"),
            "PostToolUse": mk("PostToolUse"),
            "Notification": mk("Notification"),
            "Stop": mk("Stop"),
            "SessionEnd": mk("SessionEnd"),
        }
    });
    let path = paths.dir.join("claude-settings.json");
    std::fs::write(&path, serde_json::to_string_pretty(&settings)?)?;
    Ok(path)
}

/// Extra CLI arguments to launch `preset` so that it reports status through hooks.
pub fn hook_args(preset: &AgentPreset, paths: &HookPaths, shell_id: &str) -> Vec<String> {
    let q = |s: &str| crate::presets::quote_arg(shell_id, s);
    match preset.hook {
        HookKind::Claude => match write_claude_settings(paths) {
            Ok(p) => vec!["--settings".into(), q(&fwd(&p))],
            Err(_) => vec![],
        },
        HookKind::Codex => {
            // codex runs the program with the event JSON appended as the final argument.
            let exe = fwd(&paths.cli);
            let value = format!("notify=[\"{exe}\",\"hook\",\"codex\"]");
            vec!["-c".into(), q(&value)]
        }
        HookKind::None => vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fl_core::AgentPreset;

    #[test]
    fn writes_settings_and_args() {
        let dir = std::env::temp_dir().join(format!("fl-hooks-{}", fl_core::new_id()));
        let paths = HookPaths { dir: dir.clone(), cli: PathBuf::from(r"C:\Program Files\Forgeline\forgeline.exe") };
        let presets = crate::presets::builtin();
        let claude: &AgentPreset = &presets[0];
        let args = hook_args(claude, &paths, "pwsh");
        assert_eq!(args[0], "--settings");
        let txt = std::fs::read_to_string(dir.join("claude-settings.json")).unwrap();
        assert!(txt.contains("C:/Program Files/Forgeline/forgeline.exe\\\" hook claude Stop"));
        let codex = &presets[1];
        let a = hook_args(codex, &paths, "pwsh");
        assert!(a[1].contains("notify=["));
        let _ = std::fs::remove_dir_all(dir);
    }
}
