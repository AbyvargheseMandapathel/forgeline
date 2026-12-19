//! SQLite persistence. One `Store` owns the connection; all access is serialized by a mutex,
//! which is plenty for a desktop app and keeps transactions trivially correct.

mod migrations;
mod repo;

pub use repo::Store;
