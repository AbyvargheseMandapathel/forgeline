use fl_git::{commit, diff, repo, status, worktree};
use std::path::Path;

fn sh(dir: &Path, args: &[&str]) {
    let o = fl_git::git(dir, args).unwrap();
    assert_eq!(o.code, 0, "git {:?}: {}", args, o.stderr);
}

#[test]
fn worktree_status_partial_stage() {
    let tmp = std::env::temp_dir().join(format!("fl-test-{}", fl_core::new_id()));
    let main = tmp.join("main");
    repo::init(&main).unwrap();
    sh(&main, &["config", "user.email", "t@t"]);
    sh(&main, &["config", "user.name", "t"]);
    std::fs::write(main.join("a.txt"), "1\n2\n3\n4\n5\n6\n7\n8\n").unwrap();
    std::fs::write(main.join(".env"), "X=1").unwrap();
    std::fs::write(main.join(".gitignore"), ".env\n").unwrap();
    commit::commit(&main, "init", false, true).unwrap();

    let wt = tmp.join("wt");
    worktree::add(&worktree::AddOptions { repo: &main, dest: &wt, branch: "feat/x", base: "main", existing_branch: false }).unwrap();
    assert_eq!(worktree::list(&main).unwrap().len(), 2);
    assert_eq!(repo::current_branch(&wt).unwrap(), "feat/x");
    let copied = worktree::copy_env_files(&main, &wt).unwrap();
    assert_eq!(copied, vec![".env"]);

    // two separate edits => two hunks
    std::fs::write(wt.join("a.txt"), "ONE\n2\n3\n4\n5\n6\n7\n8\nNINE\n").unwrap();
    std::fs::write(wt.join("new.txt"), "hello\n").unwrap();
    let st = status::status(&wt).unwrap();
    assert!(st.files.iter().any(|f| f.path == "a.txt" && f.unstaged));
    assert!(st.files.iter().any(|f| f.path == "new.txt" && f.untracked));

    let d = diff::file_diff(&wt, "a.txt", diff::DiffTarget::Unstaged, false, 1).unwrap();
    assert_eq!(d.hunks.len(), 2);
    // stage only the first hunk
    let p = diff::full_hunk_patch(&d, 0).unwrap();
    diff::apply_patch(&wt, &p, true, false).unwrap();
    let staged = diff::file_diff(&wt, "a.txt", diff::DiffTarget::Staged, false, 1).unwrap();
    assert_eq!(staged.additions, 1);
    assert!(staged.hunks[0].lines.iter().any(|l| l.text == "ONE"));
    let rest = diff::file_diff(&wt, "a.txt", diff::DiffTarget::Unstaged, false, 1).unwrap();
    assert!(rest.hunks[0].lines.iter().any(|l| l.text == "NINE"));

    // untracked diff
    let u = diff::file_diff(&wt, "new.txt", diff::DiffTarget::Unstaged, true, 3).unwrap();
    assert_eq!(u.additions, 1);
    assert!(u.new_file);

    // unstage + commit + branch changes
    commit::unstage(&wt, &["a.txt".into()]).unwrap();
    commit::commit(&wt, "feat", false, true).unwrap();
    let ch = status::branch_changes(&wt, "main").unwrap();
    assert_eq!(ch.len(), 2);
    assert_eq!(commit::log(&wt, 5, None).unwrap()[0].subject, "feat");

    worktree::remove(&main, wt.to_str().unwrap(), true).unwrap();
    assert!(!wt.exists());
    let _ = std::fs::remove_dir_all(&tmp);
}
