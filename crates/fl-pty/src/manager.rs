use crate::ring::Ring;
use crate::shells;
use parking_lot::Mutex;
use fl_core::{now_ms, Error, Result, TerminalInfo};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Receives terminal output. Implemented by the app layer to forward to the UI.
pub trait PtySink: Send + Sync + 'static {
    fn data(&self, id: &str, bytes: &[u8]);
    fn exit(&self, id: &str, code: Option<i32>);
}

#[derive(Debug, Clone)]
pub struct SpawnOptions {
    pub id: String,
    pub workspace_id: String,
    pub title: String,
    pub shell_id: String,
    pub cwd: String,
    pub env: Vec<(String, String)>,
    pub cols: u16,
    pub rows: u16,
    /// Typed into the shell once it starts (e.g. an agent launch command).
    pub initial_input: Option<String>,
    pub agent_id: Option<String>,
}

struct Session {
    info: Mutex<TerminalInfo>,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn Child + Send + Sync>>,
    ring: Mutex<Ring>,
    closing: AtomicBool,
}

pub struct PtyManager {
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    sink: Arc<dyn PtySink>,
}

const REPLAY_BYTES: usize = 2 * 1024 * 1024;
const COALESCE: Duration = Duration::from_millis(6);
const MAX_CHUNK: usize = 256 * 1024;

impl PtyManager {
    pub fn new(sink: Arc<dyn PtySink>) -> Arc<Self> {
        Arc::new(Self { sessions: Mutex::new(HashMap::new()), sink })
    }

    pub fn spawn(self: &Arc<Self>, o: SpawnOptions) -> Result<TerminalInfo> {
        if self.sessions.lock().contains_key(&o.id) {
            return Err(Error::Pty(format!("terminal {} already exists", o.id)));
        }
        let shell = shells::resolve(&o.shell_id).ok_or_else(|| Error::Pty(format!("shell '{}' not found", o.shell_id)))?;
        if !std::path::Path::new(&o.cwd).is_dir() {
            return Err(Error::Pty(format!("working directory does not exist: {}", o.cwd)));
        }
        let pair = native_pty_system()
            .openpty(PtySize { rows: o.rows.max(2), cols: o.cols.max(2), pixel_width: 0, pixel_height: 0 })
            .map_err(|e| Error::Pty(e.to_string()))?;

        let mut cmd = CommandBuilder::new(&shell.path);
        cmd.args(&shell.args);
        cmd.cwd(&o.cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "Forgeline");
        for (k, v) in &o.env {
            cmd.env(k, v);
        }
        let child = pair.slave.spawn_command(cmd).map_err(|e| Error::Pty(e.to_string()))?;
        drop(pair.slave);
        let pid = child.process_id();
        let mut reader = pair.master.try_clone_reader().map_err(|e| Error::Pty(e.to_string()))?;
        let writer = pair.master.take_writer().map_err(|e| Error::Pty(e.to_string()))?;

        let info = TerminalInfo {
            id: o.id.clone(),
            workspace_id: o.workspace_id.clone(),
            title: o.title.clone(),
            shell: shell.name.clone(),
            pid,
            cols: o.cols,
            rows: o.rows,
            alive: true,
            exit_code: None,
            agent_id: o.agent_id.clone(),
            created_at: now_ms(),
        };
        let session = Arc::new(Session {
            info: Mutex::new(info.clone()),
            master: Mutex::new(Some(pair.master)),
            writer: Mutex::new(writer),
            child: Mutex::new(child),
            ring: Mutex::new(Ring::new(REPLAY_BYTES)),
            closing: AtomicBool::new(false),
        });
        self.sessions.lock().insert(o.id.clone(), session.clone());

        // Reader -> channel -> coalescing flusher.
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        let id = o.id.clone();
        std::thread::Builder::new()
            .name(format!("pty-read-{id}"))
            .spawn(move || {
                let mut buf = [0u8; 16 * 1024];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if tx.send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                    }
                }
            })
            .map_err(|e| Error::Pty(e.to_string()))?;

        let this = self.clone();
        let sess = session.clone();
        let id = o.id.clone();
        std::thread::Builder::new()
            .name(format!("pty-flush-{id}"))
            .spawn(move || {
                let mut acc: Vec<u8> = Vec::new();
                'outer: loop {
                    match rx.recv() {
                        Ok(first) => acc.extend(first),
                        Err(_) => break,
                    }
                    let deadline = Instant::now() + COALESCE;
                    while acc.len() < MAX_CHUNK {
                        let left = deadline.saturating_duration_since(Instant::now());
                        if left.is_zero() {
                            break;
                        }
                        match rx.recv_timeout(left) {
                            Ok(more) => acc.extend(more),
                            Err(mpsc::RecvTimeoutError::Timeout) => break,
                            Err(mpsc::RecvTimeoutError::Disconnected) => {
                                this.emit(&sess, &id, &mut acc);
                                break 'outer;
                            }
                        }
                    }
                    this.emit(&sess, &id, &mut acc);
                }
                // Output ended (the waiter closed the pseudoconsole after the child exited).
                let code = sess.info.lock().exit_code;
                this.sink.exit(&id, code);
            })
            .map_err(|e| Error::Pty(e.to_string()))?;

        // ConPTY only reports EOF once the pseudoconsole is closed, so watch the child ourselves.
        let sess = session.clone();
        let id = o.id.clone();
        std::thread::Builder::new()
            .name(format!("pty-wait-{id}"))
            .spawn(move || {
                let code = loop {
                    let st = sess.child.lock().try_wait();
                    match st {
                        Ok(Some(s)) => break Some(s.exit_code() as i32),
                        Ok(None) => {}
                        Err(_) => break None,
                    }
                    if sess.closing.load(Ordering::Relaxed) { return; }
                    std::thread::sleep(Duration::from_millis(150));
                };
                {
                    let mut i = sess.info.lock();
                    i.alive = false;
                    i.exit_code = code;
                }
                // Let buffered output drain, then close the console so the reader sees EOF.
                std::thread::sleep(Duration::from_millis(250));
                sess.master.lock().take();
            })
            .map_err(|e| Error::Pty(e.to_string()))?;

        if let Some(input) = o.initial_input.filter(|s| !s.trim().is_empty()) {
            // Give the shell a moment to print its prompt so the command echo is tidy.
            let s = session.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(450));
                let mut w = s.writer.lock();
                let _ = w.write_all(input.as_bytes());
                let _ = w.write_all(b"\r");
                let _ = w.flush();
            });
        }
        Ok(info)
    }

    fn emit(&self, s: &Session, id: &str, acc: &mut Vec<u8>) {
        if acc.is_empty() {
            return;
        }
        // The ring lock is held across the sink call so `attach` can atomically
        // snapshot-and-subscribe without losing or duplicating bytes.
        let mut ring = s.ring.lock();
        ring.push(acc);
        self.sink.data(id, acc);
        drop(ring);
        acc.clear();
    }

    /// Run `f` with a snapshot of past output while output is paused; whatever `f` registers
    /// with the sink receives every later byte exactly once.
    pub fn attach<R>(&self, id: &str, f: impl FnOnce(Vec<u8>) -> R) -> Result<R> {
        let s = self.get(id)?;
        let ring = s.ring.lock();
        Ok(f(ring.snapshot()))
    }

    fn get(&self, id: &str) -> Result<Arc<Session>> {
        self.sessions.lock().get(id).cloned().ok_or_else(|| Error::NotFound(format!("terminal {id}")))
    }

    pub fn write(&self, id: &str, data: &[u8]) -> Result<()> {
        let s = self.get(id)?;
        let mut w = s.writer.lock();
        w.write_all(data).map_err(|e| Error::Pty(e.to_string()))?;
        w.flush().map_err(|e| Error::Pty(e.to_string()))
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<()> {
        let s = self.get(id)?;
        s.master
            .lock()
            .as_ref()
            .ok_or_else(|| Error::Pty("terminal has exited".into()))?
            .resize(PtySize { rows: rows.max(2), cols: cols.max(2), pixel_width: 0, pixel_height: 0 })
            .map_err(|e| Error::Pty(e.to_string()))?;
        let mut i = s.info.lock();
        i.cols = cols;
        i.rows = rows;
        Ok(())
    }

    /// Everything printed so far (bounded), for restoring a terminal view.
    pub fn replay(&self, id: &str) -> Result<Vec<u8>> {
        Ok(self.get(id)?.ring.lock().snapshot())
    }

    /// Bytes of output buffered so far (cheap boot-progress signal).
    pub fn output_len(&self, id: &str) -> usize {
        self.get(id).map(|s| s.ring.lock().len()).unwrap_or(0)
    }

    pub fn info(&self, id: &str) -> Result<TerminalInfo> {
        Ok(self.get(id)?.info.lock().clone())
    }

    pub fn list(&self) -> Vec<TerminalInfo> {
        let mut v: Vec<_> = self.sessions.lock().values().map(|s| s.info.lock().clone()).collect();
        v.sort_by_key(|i| i.created_at);
        v
    }

    pub fn set_title(&self, id: &str, title: &str) {
        if let Ok(s) = self.get(id) {
            s.info.lock().title = title.to_string();
        }
    }

    /// Kill the whole process tree and forget the session.
    pub fn kill(&self, id: &str) -> Result<()> {
        let s = self.sessions.lock().remove(id);
        if let Some(s) = s {
            s.closing.store(true, Ordering::Relaxed);
            let pid = s.info.lock().pid;
            if let Some(pid) = pid {
                kill_tree(pid);
            }
            let _ = s.child.lock().kill();
        }
        Ok(())
    }

    pub fn kill_workspace(&self, workspace_id: &str) {
        let ids: Vec<String> = self.list().into_iter().filter(|i| i.workspace_id == workspace_id).map(|i| i.id).collect();
        for id in ids {
            let _ = self.kill(&id);
        }
    }

    pub fn kill_all(&self) {
        let ids: Vec<String> = self.sessions.lock().keys().cloned().collect();
        for id in ids {
            let _ = self.kill(&id);
        }
    }

    pub fn pids(&self) -> Vec<(String, String, u32)> {
        self.sessions
            .lock()
            .iter()
            .filter_map(|(id, s)| {
                let i = s.info.lock();
                i.pid.filter(|_| i.alive).map(|p| (id.clone(), i.workspace_id.clone(), p))
            })
            .collect()
    }
}

pub fn kill_tree(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("kill").args(["-9", &format!("-{pid}")]).status();
    }
}
