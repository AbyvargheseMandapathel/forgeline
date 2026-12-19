use parking_lot::Mutex;
use fl_pty::{PtyManager, PtySink, SpawnOptions};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Default)]
struct Cap { out: Mutex<Vec<u8>>, exit: Mutex<Option<Option<i32>>> }
impl PtySink for Cap {
    fn data(&self, _: &str, b: &[u8]) { self.out.lock().extend_from_slice(b) }
    fn exit(&self, _: &str, c: Option<i32>) { *self.exit.lock() = Some(c) }
}

#[cfg(windows)]
#[test]
fn echo_and_exit() {
    let cap = Arc::new(Cap::default());
    let m = PtyManager::new(cap.clone());
    m.spawn(SpawnOptions {
        id: "t1".into(), workspace_id: "w".into(), title: "t".into(), shell_id: "cmd".into(),
        cwd: std::env::temp_dir().to_string_lossy().into(), env: vec![("FL_X".into(), "42".into())],
        cols: 100, rows: 30, initial_input: Some("echo val=%FL_X%".into()), agent_id: None,
    }).unwrap();
    let t = Instant::now();
    let mut answered = false;
    while t.elapsed() < Duration::from_secs(10) {
        if !answered && String::from_utf8_lossy(&cap.out.lock()).contains("\x1b[6n") { m.write("t1", b"\x1b[1;1R").unwrap(); answered = true; }
        if String::from_utf8_lossy(&cap.out.lock()).contains("val=42") { break; }
        std::thread::sleep(Duration::from_millis(50));
    }
    eprintln!("echo seen after {:?}", t.elapsed());
    assert!(String::from_utf8_lossy(&cap.out.lock()).contains("val=42"), "{:?}", String::from_utf8_lossy(&cap.out.lock()));
    assert!(!m.replay("t1").unwrap().is_empty());
    m.resize("t1", 120, 40).unwrap();
    m.write("t1", b"exit\r").unwrap();
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(10) && cap.exit.lock().is_none() { std::thread::sleep(Duration::from_millis(50)); }
    eprintln!("exit seen after {:?}", t.elapsed());
    assert!(cap.exit.lock().is_some());
    m.kill("t1").unwrap();
}
