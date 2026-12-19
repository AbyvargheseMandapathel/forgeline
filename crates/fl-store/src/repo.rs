use crate::migrations::{self, db};
use parking_lot::Mutex;
use fl_core::*;
use rusqlite::{params, Connection, OptionalExtension, Row};
use std::path::Path;

pub struct Store {
    conn: Mutex<Connection>,
}

fn project_from(r: &Row) -> rusqlite::Result<Project> {
    Ok(Project {
        id: r.get("id")?,
        name: r.get("name")?,
        path: r.get("path")?,
        color: r.get("color")?,
        default_branch: r.get("default_branch")?,
        remote_url: r.get("remote_url")?,
        worktree_root: r.get("worktree_root")?,
        sort_order: r.get("sort_order")?,
        collapsed: r.get::<_, i64>("collapsed")? != 0,
        created_at: r.get("created_at")?,
    })
}

fn ws_from(r: &Row) -> rusqlite::Result<Workspace> {
    Ok(Workspace {
        id: r.get("id")?,
        project_id: r.get("project_id")?,
        name: r.get("name")?,
        branch: r.get("branch")?,
        base_branch: r.get("base_branch")?,
        path: r.get("path")?,
        kind: WorkspaceKind::parse(&r.get::<_, String>("kind")?),
        pinned: r.get::<_, i64>("pinned")? != 0,
        archived_at: r.get("archived_at")?,
        sort_order: r.get("sort_order")?,
        created_at: r.get("created_at")?,
        last_opened_at: r.get("last_opened_at")?,
        note: r.get("note")?,
        pr_number: r.get("pr_number")?,
    })
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(p) = path.parent() {
            std::fs::create_dir_all(p)?;
        }
        let conn = Connection::open(path).map_err(db)?;
        Self::init(conn)
    }

    pub fn open_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory().map_err(db)?)
    }

    fn init(conn: Connection) -> Result<Self> {
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;").map_err(db)?;
        migrations::run(&conn)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    // ---- projects ----
    pub fn projects(&self) -> Result<Vec<Project>> {
        let c = self.conn.lock();
        let mut st = c.prepare("SELECT * FROM projects ORDER BY sort_order, created_at").map_err(db)?;
        let rows = st.query_map([], project_from).map_err(db)?;
        rows.collect::<std::result::Result<_, _>>().map_err(db)
    }

    pub fn project(&self, id: &str) -> Result<Project> {
        let c = self.conn.lock();
        c.query_row("SELECT * FROM projects WHERE id=?1", [id], project_from)
            .optional()
            .map_err(db)?
            .ok_or_else(|| Error::NotFound(format!("project {id}")))
    }

    pub fn project_by_path(&self, path: &str) -> Result<Option<Project>> {
        let c = self.conn.lock();
        c.query_row("SELECT * FROM projects WHERE path=?1", [path], project_from).optional().map_err(db)
    }

    pub fn insert_project(&self, p: &Project) -> Result<()> {
        let c = self.conn.lock();
        let next: i64 = c.query_row("SELECT COALESCE(MAX(sort_order),-1)+1 FROM projects", [], |r| r.get(0)).map_err(db)?;
        c.execute(
            "INSERT INTO projects (id,name,path,color,default_branch,remote_url,worktree_root,sort_order,collapsed,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![p.id, p.name, p.path, p.color, p.default_branch, p.remote_url, p.worktree_root, next, p.collapsed as i64, p.created_at],
        )
        .map_err(db)?;
        Ok(())
    }

    pub fn update_project(&self, p: &Project) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE projects SET name=?2,color=?3,default_branch=?4,worktree_root=?5,collapsed=?6 WHERE id=?1",
            params![p.id, p.name, p.color, p.default_branch, p.worktree_root, p.collapsed as i64],
        )
        .map_err(db)?;
        Ok(())
    }

    pub fn delete_project(&self, id: &str) -> Result<()> {
        self.conn.lock().execute("DELETE FROM projects WHERE id=?1", [id]).map_err(db)?;
        Ok(())
    }

    pub fn reorder_projects(&self, ids: &[String]) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction().map_err(db)?;
        for (i, id) in ids.iter().enumerate() {
            tx.execute("UPDATE projects SET sort_order=?2 WHERE id=?1", params![id, i as i64]).map_err(db)?;
        }
        tx.commit().map_err(db)
    }

    // ---- workspaces ----
    pub fn workspaces(&self, include_archived: bool) -> Result<Vec<Workspace>> {
        let c = self.conn.lock();
        let sql = if include_archived {
            "SELECT * FROM workspaces ORDER BY pinned DESC, sort_order, created_at"
        } else {
            "SELECT * FROM workspaces WHERE archived_at IS NULL ORDER BY pinned DESC, sort_order, created_at"
        };
        let mut st = c.prepare(sql).map_err(db)?;
        let rows = st.query_map([], ws_from).map_err(db)?;
        rows.collect::<std::result::Result<_, _>>().map_err(db)
    }

    pub fn workspace(&self, id: &str) -> Result<Workspace> {
        let c = self.conn.lock();
        c.query_row("SELECT * FROM workspaces WHERE id=?1", [id], ws_from)
            .optional()
            .map_err(db)?
            .ok_or_else(|| Error::NotFound(format!("workspace {id}")))
    }

    pub fn insert_workspace(&self, w: &Workspace) -> Result<()> {
        let c = self.conn.lock();
        let next: i64 = c
            .query_row("SELECT COALESCE(MAX(sort_order),-1)+1 FROM workspaces WHERE project_id=?1", [&w.project_id], |r| r.get(0))
            .map_err(db)?;
        c.execute(
            "INSERT INTO workspaces (id,project_id,name,branch,base_branch,path,kind,pinned,archived_at,sort_order,created_at,last_opened_at,note,pr_number) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
            params![w.id, w.project_id, w.name, w.branch, w.base_branch, w.path, w.kind.as_str(), w.pinned as i64, w.archived_at, next, w.created_at, w.last_opened_at, w.note, w.pr_number],
        )
        .map_err(db)?;
        Ok(())
    }

    pub fn update_workspace(&self, w: &Workspace) -> Result<()> {
        self.conn
            .lock()
            .execute(
                "UPDATE workspaces SET name=?2,branch=?3,base_branch=?4,pinned=?5,note=?6,pr_number=?7 WHERE id=?1",
                params![w.id, w.name, w.branch, w.base_branch, w.pinned as i64, w.note, w.pr_number],
            )
            .map_err(db)?;
        Ok(())
    }

    pub fn set_archived(&self, id: &str, at: Option<i64>) -> Result<()> {
        self.conn.lock().execute("UPDATE workspaces SET archived_at=?2 WHERE id=?1", params![id, at]).map_err(db)?;
        Ok(())
    }

    pub fn touch_workspace(&self, id: &str) -> Result<()> {
        self.conn.lock().execute("UPDATE workspaces SET last_opened_at=?2 WHERE id=?1", params![id, now_ms()]).map_err(db)?;
        Ok(())
    }

    pub fn delete_workspace(&self, id: &str) -> Result<()> {
        self.conn.lock().execute("DELETE FROM workspaces WHERE id=?1", [id]).map_err(db)?;
        Ok(())
    }

    pub fn reorder_workspaces(&self, ids: &[String]) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction().map_err(db)?;
        for (i, id) in ids.iter().enumerate() {
            tx.execute("UPDATE workspaces SET sort_order=?2 WHERE id=?1", params![id, i as i64]).map_err(db)?;
        }
        tx.commit().map_err(db)
    }

    // ---- settings / kv ----
    pub fn kv_get(&self, key: &str) -> Result<Option<String>> {
        self.conn.lock().query_row("SELECT value FROM kv WHERE key=?1", [key], |r| r.get(0)).optional().map_err(db)
    }

    pub fn kv_set(&self, key: &str, value: &str) -> Result<()> {
        self.conn
            .lock()
            .execute("INSERT INTO kv(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![key, value])
            .map_err(db)?;
        Ok(())
    }

    pub fn kv_delete(&self, key: &str) -> Result<()> {
        self.conn.lock().execute("DELETE FROM kv WHERE key=?1", [key]).map_err(db)?;
        Ok(())
    }

    pub fn settings(&self) -> Result<Settings> {
        Ok(match self.kv_get("settings")? {
            Some(s) => serde_json::from_str(&s).unwrap_or_default(),
            None => Settings::default(),
        })
    }

    pub fn set_settings(&self, s: &Settings) -> Result<()> {
        self.kv_set("settings", &serde_json::to_string(s)?)
    }

    // ---- presets ----
    /// Insert builtin presets that don't exist yet (never overwrites user edits).
    pub fn seed_presets(&self, presets: &[AgentPreset]) -> Result<()> {
        let c = self.conn.lock();
        for (i, p) in presets.iter().enumerate() {
            c.execute("INSERT OR IGNORE INTO presets(id,json,sort_order) VALUES(?1,?2,?3)", params![p.id, serde_json::to_string(p)?, i as i64]).map_err(db)?;
        }
        Ok(())
    }

    pub fn presets(&self) -> Result<Vec<AgentPreset>> {
        let c = self.conn.lock();
        let mut st = c.prepare("SELECT json FROM presets ORDER BY sort_order, rowid").map_err(db)?;
        let rows = st.query_map([], |r| r.get::<_, String>(0)).map_err(db)?;
        let mut out = Vec::new();
        for j in rows {
            if let Ok(p) = serde_json::from_str(&j.map_err(db)?) {
                out.push(p);
            }
        }
        Ok(out)
    }

    pub fn upsert_preset(&self, p: &AgentPreset) -> Result<()> {
        let c = self.conn.lock();
        let next: i64 = c.query_row("SELECT COALESCE(MAX(sort_order),-1)+1 FROM presets", [], |r| r.get(0)).map_err(db)?;
        c.execute(
            "INSERT INTO presets(id,json,sort_order) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET json=excluded.json",
            params![p.id, serde_json::to_string(p)?, next],
        )
        .map_err(db)?;
        Ok(())
    }

    pub fn delete_preset(&self, id: &str) -> Result<()> {
        self.conn.lock().execute("DELETE FROM presets WHERE id=?1 AND json LIKE '%\"builtin\":false%'", [id]).map_err(db)?;
        Ok(())
    }

    // ---- review comments ----
    pub fn comments(&self, workspace_id: &str) -> Result<Vec<ReviewComment>> {
        let c = self.conn.lock();
        let mut st = c
            .prepare("SELECT id,workspace_id,file,line,side,text,resolved,created_at FROM comments WHERE workspace_id=?1 ORDER BY created_at")
            .map_err(db)?;
        let rows = st
            .query_map([workspace_id], |r| {
                Ok(ReviewComment {
                    id: r.get(0)?,
                    workspace_id: r.get(1)?,
                    file: r.get(2)?,
                    line: r.get(3)?,
                    side: r.get(4)?,
                    text: r.get(5)?,
                    resolved: r.get::<_, i64>(6)? != 0,
                    created_at: r.get(7)?,
                })
            })
            .map_err(db)?;
        rows.collect::<std::result::Result<_, _>>().map_err(db)
    }

    pub fn add_comment(&self, c_: &ReviewComment) -> Result<()> {
        self.conn
            .lock()
            .execute(
                "INSERT INTO comments(id,workspace_id,file,line,side,text,resolved,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
                params![c_.id, c_.workspace_id, c_.file, c_.line, c_.side, c_.text, c_.resolved as i64, c_.created_at],
            )
            .map_err(db)?;
        Ok(())
    }

    pub fn update_comment(&self, id: &str, text: Option<&str>, resolved: Option<bool>) -> Result<()> {
        let c = self.conn.lock();
        if let Some(t) = text {
            c.execute("UPDATE comments SET text=?2 WHERE id=?1", params![id, t]).map_err(db)?;
        }
        if let Some(r) = resolved {
            c.execute("UPDATE comments SET resolved=?2 WHERE id=?1", params![id, r as i64]).map_err(db)?;
        }
        Ok(())
    }

    pub fn delete_comment(&self, id: &str) -> Result<()> {
        self.conn.lock().execute("DELETE FROM comments WHERE id=?1", [id]).map_err(db)?;
        Ok(())
    }

    pub fn clear_comments(&self, workspace_id: &str, resolved_only: bool) -> Result<()> {
        let sql = if resolved_only { "DELETE FROM comments WHERE workspace_id=?1 AND resolved=1" } else { "DELETE FROM comments WHERE workspace_id=?1" };
        self.conn.lock().execute(sql, [workspace_id]).map_err(db)?;
        Ok(())
    }

    // ---- automations ----
    pub fn automations(&self) -> Result<Vec<Automation>> {
        let c = self.conn.lock();
        let mut st = c
            .prepare("SELECT id,name,project_id,agent_id,prompt,cron,enabled,last_run_at,next_run_at,created_at FROM automations ORDER BY created_at")
            .map_err(db)?;
        let rows = st
            .query_map([], |r| {
                Ok(Automation {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    project_id: r.get(2)?,
                    agent_id: r.get(3)?,
                    prompt: r.get(4)?,
                    cron: r.get(5)?,
                    enabled: r.get::<_, i64>(6)? != 0,
                    last_run_at: r.get(7)?,
                    next_run_at: r.get(8)?,
                    created_at: r.get(9)?,
                })
            })
            .map_err(db)?;
        rows.collect::<std::result::Result<_, _>>().map_err(db)
    }

    pub fn upsert_automation(&self, a: &Automation) -> Result<()> {
        self.conn
            .lock()
            .execute(
                "INSERT INTO automations(id,name,project_id,agent_id,prompt,cron,enabled,last_run_at,next_run_at,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name,project_id=excluded.project_id,agent_id=excluded.agent_id,prompt=excluded.prompt,cron=excluded.cron,enabled=excluded.enabled,last_run_at=excluded.last_run_at,next_run_at=excluded.next_run_at",
                params![a.id, a.name, a.project_id, a.agent_id, a.prompt, a.cron, a.enabled as i64, a.last_run_at, a.next_run_at, a.created_at],
            )
            .map_err(db)?;
        Ok(())
    }

    pub fn delete_automation(&self, id: &str) -> Result<()> {
        self.conn.lock().execute("DELETE FROM automations WHERE id=?1", [id]).map_err(db)?;
        Ok(())
    }

    pub fn add_run(&self, r: &AutomationRun) -> Result<()> {
        self.conn
            .lock()
            .execute(
                "INSERT INTO automation_runs(id,automation_id,workspace_id,started_at,ok,message) VALUES(?1,?2,?3,?4,?5,?6)",
                params![r.id, r.automation_id, r.workspace_id, r.started_at, r.ok as i64, r.message],
            )
            .map_err(db)?;
        Ok(())
    }

    pub fn runs(&self, automation_id: &str, limit: i64) -> Result<Vec<AutomationRun>> {
        let c = self.conn.lock();
        let mut st = c
            .prepare("SELECT id,automation_id,workspace_id,started_at,ok,message FROM automation_runs WHERE automation_id=?1 ORDER BY started_at DESC LIMIT ?2")
            .map_err(db)?;
        let rows = st
            .query_map(params![automation_id, limit], |r| {
                Ok(AutomationRun { id: r.get(0)?, automation_id: r.get(1)?, workspace_id: r.get(2)?, started_at: r.get(3)?, ok: r.get::<_, i64>(4)? != 0, message: r.get(5)? })
            })
            .map_err(db)?;
        rows.collect::<std::result::Result<_, _>>().map_err(db)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proj(path: &str) -> Project {
        Project { id: new_id(), name: "p".into(), path: path.into(), color: "#fff".into(), default_branch: "main".into(), remote_url: None, worktree_root: None, sort_order: 0, collapsed: false, created_at: now_ms() }
    }
    fn ws(pid: &str, name: &str) -> Workspace {
        Workspace { id: new_id(), project_id: pid.into(), name: name.into(), branch: name.into(), base_branch: "main".into(), path: format!("C:/w/{name}"), kind: WorkspaceKind::Worktree, pinned: false, archived_at: None, sort_order: 0, created_at: now_ms(), last_opened_at: now_ms(), note: None, pr_number: None }
    }

    #[test]
    fn crud_and_cascade() {
        let s = Store::open_memory().unwrap();
        let p = proj("C:/a");
        s.insert_project(&p).unwrap();
        assert!(s.insert_project(&proj("C:/a")).is_err(), "path unique");
        let (w1, w2) = (ws(&p.id, "one"), ws(&p.id, "two"));
        s.insert_workspace(&w1).unwrap();
        s.insert_workspace(&w2).unwrap();
        assert_eq!(s.workspaces(false).unwrap().len(), 2);
        s.set_archived(&w1.id, Some(1)).unwrap();
        assert_eq!(s.workspaces(false).unwrap().len(), 1);
        assert_eq!(s.workspaces(true).unwrap().len(), 2);
        s.reorder_workspaces(&[w2.id.clone(), w1.id.clone()]).unwrap();
        assert_eq!(s.workspaces(true).unwrap()[0].id, w2.id);
        s.add_comment(&ReviewComment { id: new_id(), workspace_id: w2.id.clone(), file: "a".into(), line: 3, side: "new".into(), text: "hm".into(), resolved: false, created_at: 1 }).unwrap();
        assert_eq!(s.comments(&w2.id).unwrap().len(), 1);
        s.delete_project(&p.id).unwrap();
        assert!(s.workspaces(true).unwrap().is_empty(), "cascade");
        assert!(s.comments(&w2.id).unwrap().is_empty(), "cascade");
    }

    #[test]
    fn settings_roundtrip_and_defaults() {
        let s = Store::open_memory().unwrap();
        assert_eq!(s.settings().unwrap().terminal.font_size, 13);
        s.kv_set("settings", r#"{"theme":"dawn"}"#).unwrap();
        let st = s.settings().unwrap();
        assert_eq!(st.theme, "dawn");
        assert_eq!(st.terminal.scrollback, 10000, "missing fields default");
    }
}
