//! Agent runtime: presets & launch commands, status tracking (hooks + heuristics),
//! the local control server used by hooks and the CLI, and the automation scheduler.

pub mod hooks;
pub mod presets;
pub mod scheduler;
pub mod server;
pub mod status;
