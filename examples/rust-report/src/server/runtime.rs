use axum::{
    extract::{Request, State},
    http::{header::AUTHORIZATION, StatusCode},
    middleware::{self, Next},
    response::Response,
};
use axum::{routing::get, Extension};
use base64::{engine::general_purpose::STANDARD, Engine};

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

pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    report_sample_store::config::load_env_file()?;
    serve()
}

#[tokio::main]
async fn serve() -> Result<(), Box<dyn std::error::Error>> {
    let auth = match std::env::var("SAMPLE_API_TOKEN") {
        Ok(token) if !token.trim().is_empty() => format!("Bearer {token}"),
        Err(std::env::VarError::NotPresent) => {
            let password = std::env::var("REPORT_DEMO_PASSWORD").unwrap_or_default();
            if password.is_empty() {
                return Err("Set SAMPLE_API_TOKEN in .env or the environment".into());
            }
            format!("Basic {}", STANDARD.encode(format!("martin:{password}")))
        }
        _ => return Err("Set a nonempty SAMPLE_API_TOKEN".into()),
    };
    let media = report_sample_store::media::routes(|user: rpc::Principal| user.0)?;
    report_sample_store::initialize()?;
    let app = rpc::router()
        .merge(media)
        .route(
            "/v1/report-feed",
            get(|Extension(user): Extension<rpc::Principal>| report_sample_store::feed(user.0)),
        )
        .layer(middleware::from_fn_with_state(auth, authenticate));
    let bind = std::env::var("RUST_INSIDE_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(bind).await?;
    println!("Listening on {}", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}
