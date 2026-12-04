//! Report attachments. The same policy feeds the picker and authorizes uploads.
use crate::{database, db_error};
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header::CACHE_CONTROL, StatusCode},
    routing::{get, post},
    Extension, Json, Router,
};
use image::{ImageFormat, ImageReader, Limits};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{
    env,
    io::{self, Cursor},
};
use uuid::Uuid;

const MAX_BYTES: usize = 16 * 1024 * 1024;
const IMAGE_TYPES: &[&str] = &["jpg", "jpeg", "png", "webp"];
const VIDEO_TYPES: &[&str] = &["mp4", "mov"];

#[derive(Clone, Serialize)]
struct Policy {
    image_extensions: Vec<String>,
    video_extensions: Vec<String>,
    max_bytes: usize,
}

fn extensions(key: &str, default: &str, supported: &[&str]) -> io::Result<Vec<String>> {
    let value = match env::var(key) {
        Ok(value) => value,
        Err(env::VarError::NotPresent) => default.to_owned(),
        Err(_) => {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("{key} must be UTF-8"),
            ))
        }
    };
    let mut allowed = Vec::new();
    if !value.trim().is_empty() {
        for item in value.split(',') {
            let item = item.trim();
            let ext = item.strip_prefix('.').unwrap_or(item).to_ascii_lowercase();
            if !supported.contains(&ext.as_str()) {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!(
                        "Unsupported extension in {key}. Supported: {}",
                        supported.join(",")
                    ),
                ));
            }
            if !allowed.contains(&ext) {
                allowed.push(ext);
            }
        }
    }
    Ok(allowed)
}

impl Policy {
    fn from_env() -> io::Result<Self> {
        Ok(Self {
            image_extensions: extensions("REPORT_IMAGE_EXTENSIONS", "jpg,jpeg,png", IMAGE_TYPES)?,
            video_extensions: extensions("REPORT_VIDEO_EXTENSIONS", "mp4", VIDEO_TYPES)?,
            max_bytes: MAX_BYTES,
        })
    }

    fn allowed_extension(&self, name: &str) -> Result<String, StatusCode> {
        if name.len() > 255 || name.contains(['/', '\\']) || name.chars().any(char::is_control) {
            return Err(StatusCode::BAD_REQUEST);
        }
        let ext = std::path::Path::new(name)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if self.image_extensions.contains(&ext) || self.video_extensions.contains(&ext) {
            Ok(ext)
        } else {
            Err(StatusCode::UNSUPPORTED_MEDIA_TYPE)
        }
    }
}

#[derive(Deserialize)]
struct FileName {
    filename: String,
}

#[derive(Serialize)]
struct Receipt {
    attachment_id: String,
}

pub fn routes<P>(handle: fn(P) -> String) -> io::Result<Router>
where
    P: Clone + Send + Sync + 'static,
{
    let policy = Policy::from_env()?;
    let receive = move |Extension(user): Extension<P>,
                        State(policy): State<Policy>,
                        Path(report): Path<String>,
                        Query(file): Query<FileName>,
                        body: Bytes| async move {
        let ext = policy.allowed_extension(&file.filename)?;
        let user = handle(user);
        let receipt = tokio::task::spawn_blocking(move || {
            save_attachment(&report, &user, &file.filename, &ext, &body)
        })
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)??;
        Ok::<_, StatusCode>((StatusCode::CREATED, Json(receipt)))
    };
    Ok(Router::new()
        .route(
            "/v1/upload-policy",
            get(|State(policy): State<Policy>| async move {
                ([(CACHE_CONTROL, "no-store")], Json(policy))
            }),
        )
        .route(
            "/v1/reports/{report}/attachments",
            post(receive).layer(
                tower::ServiceBuilder::new()
                    .layer(tower::limit::ConcurrencyLimitLayer::new(4))
                    .layer(DefaultBodyLimit::max(MAX_BYTES)),
            ),
        )
        .with_state(policy))
}

fn save_attachment(
    report: &str,
    user: &str,
    filename: &str,
    ext: &str,
    data: &[u8],
) -> Result<Receipt, StatusCode> {
    let media_type = verify_content(ext, data).ok_or(StatusCode::UNSUPPORTED_MEDIA_TYPE)?;
    let id = Uuid::new_v4().to_string();
    // Only the owner can attach to a receipt. The ownership check and insert are atomic.
    let saved = database()
        .map_err(db_error)?
        .execute(
            "INSERT INTO report_attachments (id, report_id, filename, media_type, content)
         SELECT ?1, report_id, ?2, ?3, ?4 FROM reports WHERE report_id = ?5 AND reporter_id = ?6",
            params![id, filename, media_type, data, report, user],
        )
        .map_err(db_error)?;
    if saved == 0 {
        return Err(StatusCode::NOT_FOUND);
    }
    Ok(Receipt { attachment_id: id })
}

fn verify_content(ext: &str, data: &[u8]) -> Option<&'static str> {
    let format = match ext {
        "jpg" | "jpeg" => ImageFormat::Jpeg,
        "png" => ImageFormat::Png,
        "webp" => ImageFormat::WebP,
        "mp4" | "mov" => return verify_video(ext, data),
        _ => return None,
    };
    if image::guess_format(data).ok()? != format {
        return None;
    }
    let mut reader = ImageReader::with_format(Cursor::new(data), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    reader.decode().ok()?;
    Some(format.to_mime_type())
}

fn verify_video(ext: &str, data: &[u8]) -> Option<&'static str> {
    // mp4parse reads the track metadata but does not expose the file brand or mdat.
    let mut rest = data;
    let mut brand = None;
    let mut media_data = false;
    while !rest.is_empty() {
        let size = u32::from_be_bytes(rest.get(..4)?.try_into().ok()?);
        let kind = rest.get(4..8)?;
        let (size, header) = match size {
            0 => (rest.len(), 8),
            1 => (
                usize::try_from(u64::from_be_bytes(rest.get(8..16)?.try_into().ok()?)).ok()?,
                16,
            ),
            n => (n as usize, 8),
        };
        let payload = rest.get(header..size)?;
        match kind {
            b"ftyp" if brand.is_none() => brand = Some(payload.get(..4)?),
            b"ftyp" => return None,
            b"mdat" if !payload.is_empty() => media_data = true,
            _ => (),
        }
        rest = rest.get(size..)?;
    }
    if !media_data {
        return None;
    }
    let mime = match (ext, brand?) {
        ("mov", b"qt  ") => "video/quicktime",
        ("mp4", b"isom" | b"mp41" | b"mp42" | b"avc1" | b"dash" | b"M4V ") => "video/mp4",
        ("mp4", [b'i', b's', b'o', b'0'..=b'9']) => "video/mp4",
        _ => return None,
    };
    let movie = mp4parse::read_mp4(&mut Cursor::new(data)).ok()?;
    movie
        .tracks
        .iter()
        .any(|track| {
            track.track_type == mp4parse::TrackType::Video
                && track
                    .tkhd
                    .as_ref()
                    .is_some_and(|header| header.width > 0 && header.height > 0)
                && track
                    .stsd
                    .as_ref()
                    .is_some_and(|description| !description.descriptions.is_empty())
                && (movie.mvex.is_some()
                    || track.stts.as_ref().is_some_and(|times| {
                        times.samples.iter().any(|sample| sample.sample_count > 0)
                    }))
        })
        .then_some(mime)
}
