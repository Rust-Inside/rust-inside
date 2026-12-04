#[rust_inside::server]
pub fn format_handle(handle: String) -> String {
    format!("@{}", handle.trim().trim_start_matches('@').to_lowercase())
}
