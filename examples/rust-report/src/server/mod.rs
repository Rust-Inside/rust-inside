mod runtime;
pub use runtime::run;

use crate::api::common::{ReportReason, ReportReceipt, RpcContext};
use axum::http::StatusCode;

pub(crate) fn report(
    context: RpcContext,
    target_id: String,
    reason: ReportReason,
) -> Result<ReportReceipt, StatusCode> {
    let reason_code = match reason {
        ReportReason::Spam => "SPAM",
        ReportReason::Harassment => "HARASSMENT",
        ReportReason::Other => "OTHER",
    };
    report_sample_store::save(
        &context.request_id,
        &context.principal,
        &target_id,
        reason_code,
    )?;
    Ok(ReportReceipt {
        report_id: context.request_id,
        reporter_id: context.principal,
        target_id,
        reason,
    })
}
