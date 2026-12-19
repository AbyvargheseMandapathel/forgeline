use serde::{Serialize, Serializer};

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Msg(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("git: {0}")]
    Git(String),
    #[error("terminal: {0}")]
    Pty(String),
    #[error("database: {0}")]
    Db(String),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
}

impl Error {
    pub fn msg(s: impl Into<String>) -> Self {
        Error::Msg(s.into())
    }
    pub fn code(&self) -> &'static str {
        match self {
            Error::Msg(_) => "error",
            Error::NotFound(_) => "not_found",
            Error::Invalid(_) => "invalid",
            Error::Git(_) => "git",
            Error::Pty(_) => "pty",
            Error::Db(_) => "db",
            Error::Io(_) => "io",
            Error::Json(_) => "json",
        }
    }
}

/// Errors cross the IPC boundary as `{ code, message }`.
impl Serialize for Error {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = s.serialize_struct("Error", 2)?;
        st.serialize_field("code", self.code())?;
        st.serialize_field("message", &self.to_string())?;
        st.end()
    }
}
