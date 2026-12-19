//! Domain model shared by every crate. No I/O lives here.

pub mod error;
pub mod model;
pub mod settings;

pub use error::{Error, Result};
pub use model::*;
pub use settings::*;

/// New opaque id (uuid v4, simple form).
pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// Current unix time in milliseconds.
pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
