use fl_core::{Error, Result};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct GitOutput {
    pub stdout: String,
    pub stderr: String,
    pub code: i32,
}

/// Build a `Command` that never pops a console window and never prompts for credentials.
pub fn command(program: &str) -> Command {
    let mut c = Command::new(program);
    #[cfg(windows)]
    c.creation_flags(CREATE_NO_WINDOW);
    c.env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C.UTF-8");
    c
}

fn run(cwd: &Path, args: &[&str], input: Option<&[u8]>) -> Result<GitOutput> {
    let mut cmd = command("git");
    cmd.arg("-c").arg("core.quotepath=false").arg("-c").arg("core.longpaths=true");
    cmd.args(args).current_dir(cwd);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    if input.is_some() {
        cmd.stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            Error::Git("git is not installed or not on PATH".into())
        } else {
            Error::Git(e.to_string())
        }
    })?;
    if let (Some(data), Some(mut stdin)) = (input, child.stdin.take()) {
        let data = data.to_vec();
        std::thread::spawn(move || {
            let _ = stdin.write_all(&data);
        });
    }
    let out = child.wait_with_output().map_err(|e| Error::Git(e.to_string()))?;
    Ok(GitOutput {
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        code: out.status.code().unwrap_or(-1),
    })
}

/// Run git, returning raw output regardless of exit status.
pub fn git(cwd: impl AsRef<Path>, args: &[&str]) -> Result<GitOutput> {
    run(cwd.as_ref(), args, None)
}

/// Run git; non-zero exit becomes an `Error::Git` carrying stderr. Returns stdout.
pub fn git_ok(cwd: impl AsRef<Path>, args: &[&str]) -> Result<String> {
    let o = run(cwd.as_ref(), args, None)?;
    if o.code == 0 {
        Ok(o.stdout)
    } else {
        Err(Error::Git(clean_err(&o)))
    }
}

pub fn git_with_input(cwd: impl AsRef<Path>, args: &[&str], input: &str) -> Result<String> {
    let o = run(cwd.as_ref(), args, Some(input.as_bytes()))?;
    if o.code == 0 {
        Ok(o.stdout)
    } else {
        Err(Error::Git(clean_err(&o)))
    }
}

fn clean_err(o: &GitOutput) -> String {
    let s = if o.stderr.trim().is_empty() { &o.stdout } else { &o.stderr };
    let s = s.trim();
    if s.is_empty() { format!("git exited with code {}", o.code) } else { s.to_string() }
}

/// Run any program (used for `gh`), same error conventions.
pub fn run_tool(program: &str, cwd: &Path, args: &[&str]) -> Result<GitOutput> {
    let mut cmd = command(program);
    cmd.args(args).current_dir(cwd).stdin(Stdio::null());
    let out = cmd.output().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            Error::Msg(format!("`{program}` is not installed or not on PATH"))
        } else {
            Error::Msg(e.to_string())
        }
    })?;
    Ok(GitOutput {
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        code: out.status.code().unwrap_or(-1),
    })
}
