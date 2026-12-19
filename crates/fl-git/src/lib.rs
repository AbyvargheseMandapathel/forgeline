//! Thin, typed wrapper around the `git` and `gh` command line tools.
//! Shelling out (rather than libgit2) keeps behaviour identical to what agents see in terminals.

pub mod branches;
pub mod commit;
pub mod diff;
pub mod files;
pub mod gh;
pub mod names;
pub mod repo;
pub mod runner;
pub mod status;
pub mod worktree;

pub use runner::{git, git_ok, git_with_input, GitOutput};
