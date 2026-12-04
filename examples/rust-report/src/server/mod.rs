use crate::api::common::{ReportReason, ReportReceipt, RpcContext};
use rusqlite::{params, Connection};

pub(crate) fn report(
    context: RpcContext,
    target_id: String,
    reason: ReportReason,
) -> Result<ReportReceipt, String> {
    let database = std::env::var("REPORT_DATABASE").map_err(|error| error.to_string())?;
    let db = Connection::open(database).map_err(|error| error.to_string())?;
    let reason_code = match reason {
        ReportReason::Spam => "SPAM",
        ReportReason::Harassment => "HARASSMENT",
        ReportReason::Other => "OTHER",
    };
    db.execute(
        "INSERT INTO reports (report_id, reporter_id, target_id, reason) VALUES (?1, ?2, ?3, ?4)",
        params![
            context.request_id,
            context.principal,
            target_id,
            reason_code
        ],
    )
    .map_err(|error| error.to_string())?;
    Ok(ReportReceipt {
        report_id: context.request_id,
        reporter_id: context.principal,
        target_id,
        reason,
    })
}
