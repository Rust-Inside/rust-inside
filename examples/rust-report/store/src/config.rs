use std::{env, io, path::PathBuf};

/// Load the file in the launch directory before starting the Tokio runtime.
/// An environment-only deployment needs no file.
pub fn load_env_file() -> io::Result<()> {
    match dotenvy::from_path(".env") {
        Ok(()) => Ok(()),
        Err(dotenvy::Error::Io(error)) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(dotenvy::Error::Io(error)) => Err(error),
        Err(_) => Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Invalid .env file",
        )),
    }
}

pub(crate) fn database_path() -> io::Result<PathBuf> {
    match env::var("DATABASE_URL") {
        Ok(url) => sqlite_path(&url),
        Err(env::VarError::NotPresent) => Ok(env::var_os("REPORT_DATABASE")
            .map(PathBuf::from)
            .unwrap_or_else(|| "reports.sqlite".into())),
        Err(env::VarError::NotUnicode(_)) => Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "DATABASE_URL must be UTF-8",
        )),
    }
}

fn sqlite_path(url: &str) -> io::Result<PathBuf> {
    // Each request opens a connection to the same on-disk database.
    let invalid = || {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "Expected a SQLite file URL such as sqlite://./reports.sqlite in DATABASE_URL",
        )
    };
    let path = url.strip_prefix("sqlite://").ok_or_else(invalid)?;
    if path.trim().is_empty()
        || path == ":memory:"
        || path.starts_with("file:")
        || path.contains(['?', '#'])
    {
        return Err(invalid());
    }
    Ok(path.into())
}
