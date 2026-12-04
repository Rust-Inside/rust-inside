//! Shared by the Rust server and the app. Both IDs refer to accounts.
#[export_name = "report_can_report"]
pub extern "C" fn can_report(viewer_id: i32, author_id: i32) -> bool {
    viewer_id != author_id
}
