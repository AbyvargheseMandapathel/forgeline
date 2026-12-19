//! Pseudo-terminal sessions (ConPTY on Windows) with output coalescing and replay buffers,
//! shell discovery, and process-tree helpers (ports, resource usage).

pub mod manager;
pub mod procs;
pub mod ring;
pub mod shells;

pub use manager::{PtyManager, PtySink, SpawnOptions};
