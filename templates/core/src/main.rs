mod rpc {
    include!(env!("RUST_INSIDE_ROUTES"));
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let bind = std::env::var("RUST_INSIDE_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(bind).await?;
    axum::serve(listener, rpc::router()).await
}
