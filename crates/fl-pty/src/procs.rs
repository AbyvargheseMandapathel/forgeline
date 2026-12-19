//! Process-tree inspection: which ports a terminal's descendants listen on, and resource use.
use fl_core::ResourceSample;
use std::collections::{HashMap, HashSet};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

pub struct Procs {
    /// `None` if the OS refused to initialise process inspection; every query then returns nothing.
    sys: Option<System>,
}

#[derive(Debug, Clone)]
pub struct Listener {
    pub port: u16,
    pub pid: u32,
    pub address: String,
}

impl Default for Procs {
    fn default() -> Self {
        Self::new()
    }
}

impl Procs {
    pub fn new() -> Self {
        Self { sys: System::new().ok() }
    }

    pub fn refresh(&mut self) {
        let Some(sys) = self.sys.as_mut() else { return };
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_cpu().with_memory(),
        );
    }

    /// `root` and every descendant, as a set.
    pub fn tree(&self, root: u32) -> HashSet<u32> {
        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        let Some(sys) = self.sys.as_ref() else { return HashSet::from([root]) };
        for (pid, p) in sys.processes() {
            if let Some(parent) = p.parent() {
                children.entry(parent.as_u32()).or_default().push(pid.as_u32());
            }
        }
        let mut out = HashSet::new();
        let mut stack = vec![root];
        while let Some(p) = stack.pop() {
            if out.insert(p) {
                if let Some(c) = children.get(&p) {
                    stack.extend(c);
                }
            }
        }
        out
    }

    pub fn name(&self, pid: u32) -> String {
        self.sys.as_ref().and_then(|s| s.process(Pid::from_u32(pid))).map(|p| p.name().to_string_lossy().into_owned()).unwrap_or_default()
    }

    /// Aggregate usage per workspace given (workspace_id, root_pid) pairs.
    pub fn sample(&self, roots: &[(String, u32)]) -> Vec<ResourceSample> {
        let mut by_ws: HashMap<String, (f32, u64, HashSet<u32>)> = HashMap::new();
        for (ws, root) in roots {
            let e = by_ws.entry(ws.clone()).or_default();
            e.2.extend(self.tree(*root));
        }
        by_ws
            .into_iter()
            .map(|(ws, (_, _, pids))| {
                let (mut cpu, mut mem) = (0f32, 0u64);
                for p in &pids {
                    if let Some(pr) = self.sys.as_ref().and_then(|s| s.process(Pid::from_u32(*p))) {
                        cpu += pr.cpu_usage();
                        mem += pr.memory();
                    }
                }
                ResourceSample { workspace_id: ws, cpu, memory_bytes: mem, processes: pids.len() as u32 }
            })
            .collect()
    }
}

/// TCP listeners on this machine (`netstat -ano`).
pub fn listeners() -> Vec<Listener> {
    let mut cmd = std::process::Command::new(if cfg!(windows) { "netstat" } else { "ss" });
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.args(["-ano", "-p", "tcp"]).creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    {
        cmd.args(["-ltnpH"]);
    }
    match cmd.output() {
        Ok(o) => parse_netstat(&String::from_utf8_lossy(&o.stdout)),
        Err(_) => vec![],
    }
}

pub fn parse_netstat(text: &str) -> Vec<Listener> {
    let mut res: Vec<Listener> = Vec::new();
    for line in text.lines() {
        let f: Vec<&str> = line.split_whitespace().collect();
        // TCP 0.0.0.0:3000 0.0.0.0:0 LISTENING 1234
        if f.len() >= 5 && f[0].eq_ignore_ascii_case("TCP") && f[3].eq_ignore_ascii_case("LISTENING") {
            if let (Some((addr, port)), Ok(pid)) = (f[1].rsplit_once(':'), f[4].parse::<u32>()) {
                if let Ok(port) = port.parse::<u16>() {
                    if pid == 0 || pid == 4 || res.iter().any(|l| l.port == port && l.pid == pid) {
                        continue;
                    }
                    res.push(Listener { port, pid, address: addr.trim_matches(|c| c == '[' || c == ']').to_string() });
                }
            }
        }
    }
    res.sort_by_key(|l| l.port);
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn netstat_parse() {
        let t = "  Proto  Local Address          Foreign Address        State           PID\n  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       4242\n  TCP    [::]:3000              [::]:0                 LISTENING       4242\n  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       99\n  TCP    10.0.0.2:5555          1.1.1.1:443            ESTABLISHED     7\n  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       4\n";
        let l = parse_netstat(t);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].port, 3000);
        assert_eq!(l[1].address, "127.0.0.1");
    }

    #[test]
    fn samples_the_current_process() {
        let me = std::process::id();
        let mut procs = Procs::new();
        procs.refresh();
        assert!(procs.tree(me).contains(&me));
        let samples = procs.sample(&[("ws".to_string(), me)]);
        assert_eq!(samples.len(), 1);
        assert!(samples[0].memory_bytes > 0, "expected resident memory for the test process");
        assert!(samples[0].processes >= 1);
        assert!(!procs.name(me).is_empty());
    }
}
