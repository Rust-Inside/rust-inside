use axum::{
    extract::{Request, State},
    http::{header::AUTHORIZATION, StatusCode},
    middleware::{self, Next},
    response::Response,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Connection;

mod rpc {
    include!(env!("RUST_INSIDE_ROUTES"));
}

async fn authenticate(
    State(expected): State<String>,
    mut request: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    if request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        != Some(&expected)
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    request
        .extensions_mut()
        .insert(rpc::Principal("martin".into()));
    Ok(next.run(request).await)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let password = std::env::var("REPORT_DEMO_PASSWORD")?;
    if password.is_empty() {
        return Err("REPORT_DEMO_PASSWORD must be nonempty".into());
    }
    let db = Connection::open(std::env::var("REPORT_DATABASE")?)?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS reports (
            report_id TEXT PRIMARY KEY NOT NULL, reporter_id TEXT NOT NULL,
            target_id TEXT NOT NULL, reason TEXT NOT NULL
        )",
    )?;
    drop(db);
    let auth = format!("Basic {}", STANDARD.encode(format!("martin:{password}")));
    let app = rpc::router().layer(middleware::from_fn_with_state(auth, authenticate));
    let bind = std::env::var("RUST_INSIDE_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(bind).await?;
    println!("Listening on {}", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}
