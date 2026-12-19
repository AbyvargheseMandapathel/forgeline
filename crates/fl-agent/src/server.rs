//! Loopback HTTP control plane. Hooks and the `forgeline` CLI talk to the running app through it.
//! Every request must carry the per-launch token.
use fl_core::{Error, Result};
use serde_json::{json, Value};
use std::io::Read;
use std::sync::Arc;
use tiny_http::{Header, Method, Response, Server};

pub trait Handler: Send + Sync + 'static {
    /// `method` like `hook`, `workspaces.list`. Returns a JSON value.
    fn call(&self, method: &str, params: Value) -> Result<Value>;
}

pub struct ControlServer {
    pub port: u16,
    pub token: String,
}

fn json_header() -> Header {
    Header::from_bytes("Content-Type", "application/json").unwrap()
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn start(token: String, handler: Arc<dyn Handler>) -> Result<ControlServer> {
    let server = Server::http("127.0.0.1:0").map_err(|e| Error::msg(format!("control server: {e}")))?;
    let port = server.server_addr().to_ip().map(|a| a.port()).ok_or_else(|| Error::msg("no port"))?;
    let tok = token.clone();
    std::thread::Builder::new()
        .name("control-server".into())
        .spawn(move || {
            for mut req in server.incoming_requests() {
                let h = handler.clone();
                let tok = tok.clone();
                // One short-lived thread per request: a slow RPC must never block hooks.
                std::thread::spawn(move || {
                    let authed = req
                        .headers()
                        .iter()
                        .find(|x| x.field.equiv("Authorization"))
                        .map(|x| constant_time_eq(x.value.as_str().trim_start_matches("Bearer ").trim(), &tok))
                        .unwrap_or(false);
                    if req.url() == "/health" {
                        let _ = req.respond(Response::from_string("{\"ok\":true}").with_header(json_header()));
                        return;
                    }
                    if !authed {
                        let _ = req.respond(Response::from_string("{\"error\":\"unauthorized\"}").with_status_code(401).with_header(json_header()));
                        return;
                    }
                    if *req.method() != Method::Post {
                        let _ = req.respond(Response::from_string("{\"error\":\"POST only\"}").with_status_code(405).with_header(json_header()));
                        return;
                    }
                    let mut body = String::new();
                    let _ = req.as_reader().take(1 << 20).read_to_string(&mut body);
                    let method = req.url().trim_start_matches("/rpc/").trim_start_matches('/').to_string();
                    let params: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                    let (code, out) = match h.call(&method, params) {
                        Ok(v) => (200, json!({ "ok": true, "result": v })),
                        Err(e) => (400, json!({ "ok": false, "error": e.to_string() })),
                    };
                    let _ = req.respond(Response::from_string(out.to_string()).with_status_code(code).with_header(json_header()));
                });
            }
        })
        .map_err(|e| Error::msg(e.to_string()))?;
    Ok(ControlServer { port, token })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpStream;

    struct Echo;
    impl Handler for Echo {
        fn call(&self, m: &str, p: Value) -> Result<Value> {
            if m == "fail" { return Err(Error::msg("nope")); }
            Ok(json!({ "method": m, "params": p }))
        }
    }

    fn post(port: u16, path: &str, token: Option<&str>, body: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let auth = token.map(|t| format!("Authorization: Bearer {t}\r\n")).unwrap_or_default();
        write!(s, "POST {path} HTTP/1.1\r\nHost: x\r\n{auth}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        let mut r = String::new();
        s.read_to_string(&mut r).unwrap();
        r
    }

    #[test]
    fn auth_and_rpc() {
        let srv = start("secret".into(), Arc::new(Echo)).unwrap();
        assert!(post(srv.port, "/rpc/hook", None, "{}").starts_with("HTTP/1.1 401"));
        assert!(post(srv.port, "/rpc/hook", Some("bad"), "{}").starts_with("HTTP/1.1 401"));
        let ok = post(srv.port, "/rpc/workspaces.list", Some("secret"), r#"{"a":1}"#);
        assert!(ok.starts_with("HTTP/1.1 200") && ok.contains("workspaces.list") && ok.contains("\"a\":1"));
        assert!(post(srv.port, "/rpc/fail", Some("secret"), "{}").starts_with("HTTP/1.1 400"));
    }
}
