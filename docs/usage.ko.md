# Rust API 서버와 호출용 SDK

[English](usage.md) · [저장소 개요](../README.ko.md)

## Rust에서 API 작성하기

새 서비스 저장소에 [서비스 템플릿](../templates/core)을 복사합니다. `src/lib.rs`가 공개하는 `api` 모듈에 동기 함수를 작성하고 `#[rust_inside::server]`를 붙입니다. `src/main.rs`는 생성된 Axum 라우터를 실행합니다. 인증 미들웨어와 DB 접근 코드도 같은 서비스에 둡니다.

```rust
#[rust_inside::server]
pub fn format_handle(handle: String) -> String {
    format!("@{}", handle.trim().trim_start_matches('@').to_lowercase())
}
```

Node.js 22 이상과 안정 버전 Rust가 필요합니다. 아래 명령은 Rust Inside를 서비스 저장소 옆에 체크아웃한 경우입니다. 처음 생성한 서비스에서는 Cargo.lock을 생성해 커밋하세요.

```sh
cargo generate-lockfile
node ../rust-inside/scripts/sdk/generate-rpc.mjs rust-inside.json generated
RUST_INSIDE_ROUTES="$PWD/generated/routes.rs" cargo run --locked
```

다른 터미널에서 호출하면 `"@martin"`을 반환합니다.

```sh
curl http://127.0.0.1:8080/rpc/formatHandle \
  -H 'Content-Type: application/json' -d '{"handle":" Martin "}'
```

생성기는 빈 출력 디렉터리를 사용합니다. 각 실행은 Rust 서버 라우트, `swift/`의 SwiftPM 소스 패키지, `openapi.json`을 생성합니다. RPC 입력과 반환값에는 `String`, `i32`, `i64`, 필드 없는 enum 및 이 타입들로 구성된 공개 구조체를 쓸 수 있습니다. `Result<T, String>`은 성공 시 T를 반환하고 실패 시 HTTP 500을 반환합니다. HTTP 오류를 직접 지정하려면 `axum::http::StatusCode`를 가져와 `Result<T, StatusCode>`를 반환하세요. JSON 키는 Rust 필드명, enum 값은 `SCREAMING_SNAKE_CASE`입니다.

## SDK에 Rust 규칙 포함하기

로컬 규칙을 SDK에 넣으려면 서비스의 Cargo 의존성에 해당 `cdylib`를 포함하고 아래 설정을 추가하세요. 규칙은 두 `i32`를 받아 `bool`을 반환하는 C ABI 함수를 내보내며 외부 Wasm 함수를 호출하지 않아야 합니다. SDK 생성 환경에서 `rustup target add wasm32-unknown-unknown`을 한 번 실행하세요. 릴리스 워크플로는 이 단계를 자동으로 실행합니다.

```json
{ "clientPolicy": { "package": "report-policy", "export": "report_can_report", "method": "canReport" } }
```

서버에서 파일 정책 조회와 바이너리 업로드를 제공한다면 매니페스트에 경로를 지정하세요. 생성된 SDK는 `uploadPolicy()`와 `uploadAttachment`를 제공합니다.

```json
{ "attachments": { "policyPath": "/v1/upload-policy", "uploadPath": "/v1/reports/{parentId}/attachments" } }
```

## 인증과 저장

서버에서 인증한 사용자가 필요하면 함수 인자에 `RpcContext`를 추가합니다. 구조체에는 `principal: String`과 `request_id: String` 공개 필드를 둡니다. 인증 미들웨어가 검증한 사용자를 `rpc::Principal`로 요청에 넣으면 라우터가 요청 ID를 생성해 함수에 전달합니다. SDK에는 클라이언트가 제공할 인자만 나타납니다. 동기 Rust 함수는 Tokio의 블로킹 작업에서 실행됩니다. [인증 미들웨어](../examples/rust-report/src/main.rs) · [SQLite 저장](../examples/rust-report/src/server/mod.rs)

기존 JVM 또는 Node 서버 설정을 이전하려면 인증·저장을 Rust 서버에 연결하고 `backend`를 `rust`로 변경한 뒤 `repositories.backend`를 제거하세요. 신고 예제는 기존 Swift의 호출 형태와 JSON 필드명을 유지합니다.

## 빌드와 배포

Cargo.toml 옆에 아래처럼 `rust-inside.json`을 둡니다. SDK를 배포할 플랫폼의 저장소만 적습니다. 빈 객체여도 서버와 API 명세를 빌드합니다. 워크스페이스에서는 `crate`로 서비스의 Cargo.toml 경로를 지정하고, 실행 파일이 여러 개면 Cargo의 `package.default-run`으로 서버를 선택합니다.

```json
{
  "backend": "rust",
  "api": "src/api.rs",
  "repositories": {
    "ios": "your-org/reports-ios",
    "android": "your-org/reports-android",
    "flutter": "your-org/reports-flutter",
    "web": "your-org/reports-web"
  },
  "requiredApi": { "backend": ["report"], "ios": ["report"] }
}
```

1. [릴리스 템플릿](../templates/release.yml)을 서비스의 `.github/workflows/release.yml`에 복사하고 Rust Inside 커밋을 고정합니다. SDK 저장소마다 기본 브랜치에 첫 커밋을 둡니다. 서비스 저장소의 Actions 시크릿 `RUST_INSIDE_RELEASE_TOKEN`에 SDK 저장소의 Contents 쓰기 권한을 설정합니다.
2. **Release Rust service → Run workflow**로 시험 빌드를 실행합니다. Actions의 `rust-service-release` 아티팩트에서 결과를 확인합니다.
3. 서비스에 `v1.2.3` 형식의 태그를 푸시하면 서비스 릴리스에 Linux x86-64 실행 파일 압축본과 `openapi.json`이 올라가고, 각 SDK 저장소에 같은 버전이 게시됩니다. 실행 파일을 운영 호스트에 배치하고 서비스의 주소·인증·DB 설정을 적용하세요.

| 호출 환경 | SDK 설치 방법 |
| --- | --- |
| iOS | SwiftPM에서 iOS SDK 저장소 URL과 버전을 지정 |
| Android | 릴리스의 Kotlin Gradle 프로젝트 압축을 풀고 앱의 Gradle 빌드에 라이브러리로 포함 |
| Flutter | pubspec의 Git 의존성에 SDK 저장소, `ref: v1.2.3`, `path: flutter` 지정 |
| 웹 | 릴리스의 `.tgz`를 다운로드해 `npm install ./reports-web-1.2.3.tgz` 실행 |

웹 앱과 서버의 출처가 다르면 Rust 서버에서 웹 앱의 출처, JSON 요청과 Authorization 헤더를 허용하도록 CORS를 설정하세요.

로컬에서도 `install-openapi-generator.sh`로 생성기 JAR를 받고 `OPENAPI_GENERATOR_JAR`에 경로를 설정한 후 `node scripts/sdk/rpc-packages.mjs <생성된 디렉터리> <아티팩트 디렉터리> 1.2.3`으로 선택한 SDK를 패키징할 수 있습니다. Java 17 이상, npm 및 Python 3이 필요합니다.

## 기존 앱 내장 라이브러리

앱에서 Rust 라이브러리를 직접 실행하는 기존 프로젝트는 [네이티브 바인딩 릴리스 워크플로](../.github/workflows/release-sdk.yml) 또는 [iOS 전용 워크플로](../templates/release-ios.yml)를 사용합니다. 이 절의 타입과 플랫폼 선택자는 내장 라이브러리에 적용됩니다.

### SDK에서 호출할 함수 지정하기

`api` 모듈의 공개 API는 기본적으로 설정한 모든 SDK에서 쓸 수 있습니다. `exports`로 동기 함수를 고를 때는 경로, 인자, 반환 타입을 적으세요.

```rust
// src/api.rs
pub fn api_version() -> u32 { 1 }

#[rust_inside::app]
pub mod profile {
    pub fn avatar_size() -> u32 { 48 }

    #[rust_inside::web]
    pub fn share_path(handle: String) -> String { format!("/users/{handle}") }
}
```

`apiVersion()`은 모든 대상에 배포됩니다. `avatarSize()`는 모듈의 `app`을 따라 iOS·Android·Flutter에, `sharePath(handle)`은 함수의 `web`을 따라 브라우저에만 배포됩니다.

코어의 `Cargo.toml`에 공개 Rust Inside 저장소의 매크로 의존성을 추가하세요. [속성 매크로](../annotations)

```toml
[dependencies]
rust_inside = { package = "rust-inside-annotations", git = "https://github.com/Rust-Inside/rust-inside.git" }
```

`app`, `ios`, `android`, `flutter`, `web`, `server`는 함수, 모듈, 클라이언트 `impl`, 공개 trait에 붙일 수 있습니다. `app`과 `web`을 함께 지정하면 앱과 웹에 공개됩니다. `exports`에서는 항목의 `"platforms": ["app", "web"]`으로 같은 대상을 지정합니다.

공개 구조체와 같은 모듈에 `pub fn new(...) -> Self`와 비동기 메서드를 둡니다. 샘플의 `pub async fn get_me(&self) -> Result<Me, String>`에서 `Me`의 필드는 공개입니다. 플랫폼에 메서드가 하나라도 공개되면 생성자도 함께 노출됩니다.

동기 함수의 인자·반환값, 클라이언트 메서드의 인자, 레코드 필드에는 `bool`, 8~64비트 정수, `f32`, `f64`, `String`, `Vec<u8>`, `Vec<u32>`, `Vec<String>`을 쓸 수 있습니다. 동기 함수는 `()`도 반환할 수 있습니다.

### iOS용 Swift 패키지만 배포하기

iOS 전용 워크플로는 SDK 저장소의 버전 태그에 Swift 소스와 XCFramework를 함께 올립니다. 저장소가 비공개여도 Git 읽기 권한이 있으면 SwiftPM으로 설치할 수 있습니다.

UniFFI로 API를 공개한 경우 아래처럼 해당 crate 경로를 지정하세요.

```json
{
  "backend": "rust",
  "uniffi": { "crate": "mobile-api/Cargo.toml" },
  "repositories": { "ios": "my-team/thermometer-ios-sdk" }
}
```

이 crate는 `staticlib`을 빌드해야 합니다. Rust Inside는 Cargo 잠금 파일의 UniFFI 버전과 기존 모듈명·함수 서명으로 Swift 바인딩을 생성합니다. `api`나 `exports`도 같은 워크플로를 쓸 수 있습니다.

코어에 iOS 워크플로를 복사하고 Rust Inside 커밋을 고정하세요. SDK 저장소에 쓰기 권한을 준 배포 키의 개인 키를 코어의 Actions 시크릿 `RUST_INSIDE_IOS_PUBLISH_KEY`에 넣습니다. 공개 도구는 GitHub 기본 토큰으로 읽습니다. 비공개 도구를 쓰면 체크아웃할 `repository`를 바꾸고 읽기 키를 `RUST_INSIDE_TOOLS_SSH_KEY`에 넣으세요.

코어에 `vX.Y.Z` 태그를 푸시하면 워크플로가 코어 테스트와 Swift 패키지 빌드·링크 검사를 거쳐 SDK에도 같은 태그를 게시합니다. 패키지는 iOS 18 이상 기기와 arm64·x86_64 시뮬레이터를 지원합니다. [iOS 워크플로 템플릿](../templates/release-ios.yml)
