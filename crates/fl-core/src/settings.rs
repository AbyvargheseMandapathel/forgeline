use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// All user settings. Stored as one JSON document; unknown/missing fields fall back to defaults,
/// so adding a field is always backwards compatible.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    pub accent: String,
    pub ui_scale: f32,
    pub sidebar_width: u32,
    pub right_panel_width: u32,
    pub terminal: TerminalSettings,
    pub git: GitSettings,
    pub notifications: NotificationSettings,
    pub default_agent: String,
    pub default_shell: String,
    pub hotkeys: BTreeMap<String, String>,
    pub confirm_before_delete: bool,
    pub open_in_editor: String,
    pub onboarded: bool,
    pub minimize_to_tray: bool,
    pub launch_at_login: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TerminalSettings {
    pub font_family: String,
    pub font_size: u32,
    pub line_height: f32,
    pub cursor_style: String,
    pub cursor_blink: bool,
    pub scrollback: u32,
    pub copy_on_select: bool,
    pub gpu: bool,
    pub bell: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GitSettings {
    pub branch_prefix: String,
    pub auto_fetch: bool,
    pub run_setup_scripts: bool,
    pub copy_env_files: bool,
    pub delete_branch_on_remove: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NotificationSettings {
    pub enabled: bool,
    pub sound: bool,
    pub sound_name: String,
    pub on_done: bool,
    pub on_attention: bool,
    pub only_when_unfocused: bool,
    pub taskbar_badge: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "midnight".into(),
            accent: "#ff7a2f".into(),
            ui_scale: 1.0,
            sidebar_width: 272,
            right_panel_width: 420,
            terminal: TerminalSettings::default(),
            git: GitSettings::default(),
            notifications: NotificationSettings::default(),
            default_agent: "claude".into(),
            default_shell: "auto".into(),
            hotkeys: BTreeMap::new(),
            confirm_before_delete: true,
            open_in_editor: "code".into(),
            onboarded: false,
            minimize_to_tray: false,
            launch_at_login: false,
        }
    }
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            font_family: "'Cascadia Code', 'JetBrains Mono', Consolas, monospace".into(),
            font_size: 13,
            line_height: 1.2,
            cursor_style: "bar".into(),
            cursor_blink: true,
            scrollback: 10000,
            copy_on_select: false,
            gpu: true,
            bell: true,
        }
    }
}

impl Default for GitSettings {
    fn default() -> Self {
        Self {
            branch_prefix: "forgeline/".into(),
            auto_fetch: true,
            run_setup_scripts: true,
            copy_env_files: true,
            delete_branch_on_remove: false,
        }
    }
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            sound: true,
            sound_name: "chime".into(),
            on_done: true,
            on_attention: true,
            only_when_unfocused: true,
            taskbar_badge: true,
        }
    }
}
