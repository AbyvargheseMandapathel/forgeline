//! `forgeline` — command line control for the running Forgeline app, and the hook shim agents call.
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

struct Conn {
    host: String,
    token: String,
}

fn home() -> std::path::PathBuf {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(Into::into).unwrap_or_default()
}

fn discover() -> Option<Conn> {
    if let (Ok(url), Ok(token)) = (std::env::var("FORGELINE_HOOK_URL"), std::env::var("FORGELINE_TOKEN")) {
        return Some(Conn { host: url.trim_start_matches("http://").trim_end_matches('/').to_string(), token });
    }
    let txt = std::fs::read_to_string(home().join(".forgeline").join("server.json")).ok()?;
    let v: Value = serde_json::from_str(&txt).ok()?;
    Some(Conn { host: format!("127.0.0.1:{}", v.get("port")?.as_u64()?), token: v.get("token")?.as_str()?.to_string() })
}

fn rpc(c: &Conn, method: &str, params: Value) -> Result<Value, String> {
    let addr = c.host.to_socket_addrs().map_err(|e| e.to_string())?.next().ok_or("bad address")?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(800)).map_err(|_| "Forgeline is not running".to_string())?;
    s.set_read_timeout(Some(Duration::from_secs(30))).ok();
    let body = params.to_string();
    write!(
        s,
        "POST /rpc/{method} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        c.host, c.token, body.len()
    )
    .map_err(|e| e.to_string())?;
    let mut resp = String::new();
    s.read_to_string(&mut resp).map_err(|e| e.to_string())?;
    let json_body = resp.split("\r\n\r\n").nth(1).unwrap_or("");
    let v: Value = serde_json::from_str(json_body).map_err(|_| format!("bad response: {resp}"))?;
    if v.get("ok").and_then(|x| x.as_bool()) == Some(true) {
        Ok(v.get("result").cloned().unwrap_or(Value::Null))
    } else {
        Err(v.get("error").and_then(|e| e.as_str()).unwrap_or("request failed").to_string())
    }
}

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

fn has(args: &[String], name: &str) -> bool {
    args.iter().any(|a| a == name)
}

fn read_stdin_nonblocking() -> String {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut s = String::new();
        let _ = std::io::stdin().read_to_string(&mut s);
        let _ = tx.send(s);
    });
    rx.recv_timeout(Duration::from_millis(400)).unwrap_or_default()
}

const HELP: &str = "forgeline — control the Forgeline app

USAGE
  forgeline status
  forgeline projects list | add <path>
  forgeline workspaces list [--project <name>]
  forgeline workspaces create --project <name|id> [--name <n>] [--base <branch>] [--agent <id>] [--prompt <text>]
  forgeline workspaces open|archive|delete <id|name>
  forgeline notify <title> [message]
  forgeline hook <agent> <event> [json]      (used by agent integrations)
  forgeline --version";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("");

    // Hooks must be silent and never fail the agent.
    if cmd == "hook" {
        let agent = args.get(1).cloned().unwrap_or_default();
        let (event, payload) = if agent == "codex" {
            let j = args.last().filter(|_| args.len() > 2).cloned().unwrap_or_default();
            let v: Value = serde_json::from_str(&j).unwrap_or(Value::Null);
            (v.get("type").and_then(|t| t.as_str()).unwrap_or("agent-turn-complete").to_string(), v)
        } else {
            let ev = args.get(2).cloned().unwrap_or_default();
            let v: Value = serde_json::from_str(&read_stdin_nonblocking()).unwrap_or(Value::Null);
            (ev, v)
        };
        let message = payload.get("message").and_then(|m| m.as_str()).or_else(|| payload.get("last-assistant-message").and_then(|m| m.as_str())).map(|s| s.chars().take(240).collect::<String>());
        if let Some(c) = discover() {
            let _ = rpc(&c, "hook", json!({ "paneId": std::env::var("FORGELINE_PANE_ID").unwrap_or_default(), "agent": agent, "event": event, "message": message }));
        }
        return;
    }

    if cmd.is_empty() || has(&args, "--help") || has(&args, "-h") || cmd == "help" {
        println!("{HELP}");
        return;
    }
    if has(&args, "--version") || cmd == "version" {
        println!("forgeline {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    let Some(conn) = discover() else {
        eprintln!("Forgeline is not running (no control server found). Start the app first.");
        std::process::exit(2);
    };
    let sub = args.get(1).map(|s| s.as_str()).unwrap_or("");
    let json_out = has(&args, "--json");

    let result: Result<Value, String> = match (cmd, sub) {
        ("status", _) => rpc(&conn, "status", json!({})),
        ("projects", "list") => rpc(&conn, "projects.list", json!({})),
        ("projects", "add") => rpc(&conn, "projects.add", json!({ "path": args.get(2).cloned().unwrap_or_default() })),
        ("workspaces", "list") => rpc(&conn, "workspaces.list", json!({ "project": flag(&args, "--project") })),
        ("workspaces", "create") => rpc(
            &conn,
            "workspaces.create",
            json!({ "project": flag(&args, "--project"), "name": flag(&args, "--name"), "base": flag(&args, "--base"), "agent": flag(&args, "--agent"), "prompt": flag(&args, "--prompt") }),
        ),
        ("workspaces", "open" | "archive" | "delete") => rpc(&conn, &format!("workspaces.{sub}"), json!({ "workspace": args.get(2).cloned().unwrap_or_default() })),
        ("notify", _) => rpc(&conn, "notify", json!({ "title": args.get(1).cloned().unwrap_or_default(), "message": args.get(2).cloned().unwrap_or_default(), "paneId": std::env::var("FORGELINE_PANE_ID").ok() })),
        _ => {
            eprintln!("unknown command\n\n{HELP}");
            std::process::exit(64);
        }
    };

    match result {
        Ok(v) => {
            if json_out || !v.is_array() {
                println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default());
            } else {
                for item in v.as_array().unwrap() {
                    let g = |k: &str| item.get(k).and_then(|x| x.as_str()).unwrap_or("");
                    println!("{}\t{}\t{}", g("id"), g("name"), if g("branch").is_empty() { g("path") } else { g("branch") });
                }
            }
        }
        Err(e) => {
            eprintln!("error: {e}");
            std::process::exit(1);
        }
    }
}
