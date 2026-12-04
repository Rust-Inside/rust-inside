pub mod config;
pub mod media;

use axum::{http::StatusCode, Json};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;

fn database() -> Result<Connection, Box<dyn std::error::Error>> {
    Ok(Connection::open(config::database_path()?)?)
}

fn db_error(error: impl std::fmt::Display) -> StatusCode {
    eprintln!("Report database error: {error}");
    StatusCode::INTERNAL_SERVER_ERROR
}

pub fn initialize() -> Result<(), Box<dyn std::error::Error>> {
    database()?.execute_batch(
        "BEGIN;
         CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, handle TEXT UNIQUE NOT NULL);
         CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY NOT NULL, author_id INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS reports (
             report_id TEXT PRIMARY KEY NOT NULL, reporter_id TEXT NOT NULL,
             target_id TEXT NOT NULL, reason TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS report_attachments (
             id TEXT PRIMARY KEY NOT NULL, report_id TEXT NOT NULL REFERENCES reports(report_id),
             filename TEXT NOT NULL, media_type TEXT NOT NULL, content BLOB NOT NULL
         );
         INSERT OR IGNORE INTO accounts VALUES (42, 'martin'), (7, 'sam');
         INSERT OR IGNORE INTO posts VALUES ('post-own', 42), ('post-42', 7);
         COMMIT;",
    )?;
    Ok(())
}

fn viewer_id(db: &Connection, handle: &str) -> Result<i32, StatusCode> {
    db.query_row("SELECT id FROM accounts WHERE handle = ?1", [handle], |r| {
        r.get(0)
    })
    .optional()
    .map_err(db_error)?
    .ok_or(StatusCode::UNAUTHORIZED)
}

#[derive(Serialize)]
pub struct Feed {
    viewer_id: i32,
    posts: Vec<Post>,
}

#[derive(Serialize)]
struct Post {
    id: String,
    author_id: i32,
}

pub async fn feed(handle: String) -> Result<Json<Feed>, StatusCode> {
    tokio::task::spawn_blocking(move || {
        let mut db = database().map_err(db_error)?;
        let tx = db.transaction().map_err(db_error)?;
        let viewer_id = viewer_id(&tx, &handle)?;
        let mut query = tx
            .prepare("SELECT id, author_id FROM posts ORDER BY id")
            .map_err(db_error)?;
        let posts = query
            .query_map([], |r| {
                Ok(Post {
                    id: r.get(0)?,
                    author_id: r.get(1)?,
                })
            })
            .map_err(db_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(db_error)?;
        Ok(Json(Feed { viewer_id, posts }))
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
}

pub fn save(
    report_id: &str,
    principal: &str,
    target_id: &str,
    reason: &str,
) -> Result<(), StatusCode> {
    let mut db = database().map_err(db_error)?;
    // Read the current author and write the receipt in the same transaction.
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(db_error)?;
    let viewer = viewer_id(&tx, principal)?;
    let author = tx
        .query_row(
            "SELECT author_id FROM posts WHERE id = ?1",
            [target_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_error)?
        .ok_or(StatusCode::NOT_FOUND)?;
    if !report_policy::can_report(viewer, author) {
        return Err(StatusCode::FORBIDDEN);
    }
    tx.execute(
        "INSERT INTO reports (report_id, reporter_id, target_id, reason) VALUES (?1, ?2, ?3, ?4)",
        params![report_id, principal, target_id, reason],
    )
    .map_err(db_error)?;
    tx.commit().map_err(db_error)
}
