use fl_core::ShellInfo;
use std::path::{Path, PathBuf};

fn which(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let p = dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn info(id: &str, name: &str, path: &Path, args: &[&str]) -> ShellInfo {
    ShellInfo { id: id.into(), name: name.into(), path: path.to_string_lossy().into_owned(), args: args.iter().map(|s| s.to_string()).collect() }
}

/// Shells available on this machine, best default first.
pub fn detect() -> Vec<ShellInfo> {
    let mut v = Vec::new();
    if cfg!(windows) {
        if let Some(p) = which("pwsh.exe").or_else(|| {
            let p = PathBuf::from(r"C:\Program Files\PowerShell\7\pwsh.exe");
            p.is_file().then_some(p)
        }) {
            v.push(info("pwsh", "PowerShell 7", &p, &["-NoLogo"]));
        }
        if let Some(root) = std::env::var_os("SystemRoot") {
            let p = PathBuf::from(&root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
            if p.is_file() {
                v.push(info("powershell", "Windows PowerShell", &p, &["-NoLogo"]));
            }
            let c = PathBuf::from(&root).join(r"System32\cmd.exe");
            if c.is_file() {
                v.push(info("cmd", "Command Prompt", &c, &[]));
            }
            let w = PathBuf::from(&root).join(r"System32\wsl.exe");
            if w.is_file() {
                v.push(info("wsl", "WSL", &w, &[]));
            }
        }
        for cand in [r"C:\Program Files\Git\bin\bash.exe", r"C:\Program Files (x86)\Git\bin\bash.exe"] {
            let p = PathBuf::from(cand);
            if p.is_file() {
                v.push(info("gitbash", "Git Bash", &p, &["--login", "-i"]));
                break;
            }
        }
    } else {
        let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        v.push(info("default", "Default shell", Path::new(&sh), &["-l"]));
    }
    v
}

pub fn resolve(id: &str) -> Option<ShellInfo> {
    let all = detect();
    if id == "auto" || id.is_empty() {
        return all.into_iter().next();
    }
    all.into_iter().find(|s| s.id == id)
}

/// Quote a path for the given shell id so it can be pasted into a command line.
pub fn quote(shell_id: &str, s: &str) -> String {
    match shell_id {
        "cmd" => format!("\"{}\"", s.replace('"', "\"\"")),
        "pwsh" | "powershell" => format!("'{}'", s.replace('\'', "''")),
        _ => format!("'{}'", s.replace('\'', "'\\''")),
    }
}
