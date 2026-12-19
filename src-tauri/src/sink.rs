use parking_lot::Mutex;
use fl_agent::status::StatusHub;
use fl_pty::{PtyManager, PtySink};
use serde_json::json;
use std::collections::HashMap;
use std::sync::{Arc, OnceLock, Weak};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter};

/// Bridges PTY output to the webview over per-terminal binary IPC channels.
pub struct TerminalSink {
    app: AppHandle,
    hub: Arc<StatusHub>,
    channels: Mutex<HashMap<String, Channel<InvokeResponseBody>>>,
    pty: OnceLock<Weak<PtyManager>>,
}

const DSR: &[u8] = b"\x1b[6n";

impl TerminalSink {
    pub fn new(app: AppHandle, hub: Arc<StatusHub>) -> Arc<Self> {
        Arc::new(Self { app, hub, channels: Mutex::new(HashMap::new()), pty: OnceLock::new() })
    }

    pub fn bind(&self, pty: &Arc<PtyManager>) {
        let _ = self.pty.set(Arc::downgrade(pty));
    }

    /// Subscribe `ch` to terminal `id`, first sending everything printed so far.
    pub fn attach(&self, pty: &PtyManager, id: &str, ch: Channel<InvokeResponseBody>) -> fl_core::Result<()> {
        pty.attach(id, |replay| {
            if !replay.is_empty() {
                let _ = ch.send(InvokeResponseBody::Raw(replay));
            }
            self.channels.lock().insert(id.to_string(), ch);
        })
    }

    pub fn detach(&self, id: &str) {
        self.channels.lock().remove(id);
    }
}

impl PtySink for TerminalSink {
    fn data(&self, id: &str, bytes: &[u8]) {
        self.hub.on_output(id);
        let guard = self.channels.lock();
        match guard.get(id) {
            Some(ch) => {
                if ch.send(InvokeResponseBody::Raw(bytes.to_vec())).is_err() {
                    drop(guard);
                    self.channels.lock().remove(id);
                }
            }
            None => {
                // Nobody is rendering this terminal (e.g. started by an automation). ConPTY stalls
                // until its cursor-position query is answered, so answer it on the UI's behalf.
                if bytes.windows(DSR.len()).any(|w| w == DSR) {
                    if let Some(p) = self.pty.get().and_then(|w| w.upgrade()) {
                        let _ = p.write(id, b"\x1b[1;1R");
                    }
                }
            }
        }
    }

    fn exit(&self, id: &str, code: Option<i32>) {
        self.channels.lock().remove(id);
        self.hub.on_exit(id);
        let _ = self.app.emit("terminal:exit", json!({ "id": id, "code": code }));
    }
}
