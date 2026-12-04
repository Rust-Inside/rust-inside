# Rust Inside

[English](README.md)

비즈니스 로직과 인증, 저장은 Rust 서버에 작성합니다. Rust Inside는 공개 함수에서 HTTP 라우트와 클라이언트 SDK를 만듭니다.

```rust
#[rust_inside::server]
pub fn report(context: RpcContext, target_id: String, reason: ReportReason)
    -> Result<ReportReceipt, StatusCode>
```

Swift·Kotlin·Dart·웹 앱은 SDK 하나를 설치하면 `canReport(viewerId, authorId)`로 확인하고 `report`로 신고할 수 있습니다. SDK에는 서버가 쓰는 Rust 규칙이 포함됩니다. 서버는 `POST /rpc/report`를 받으면 현재 작성자를 다시 확인한 뒤 저장합니다. [실행 가능한 신고 예제](examples/rust-report/README.ko.md) · [샘플 Rust 서버 및 플랫폼 SDK](https://github.com/Rust-Inside/sample-rust-core/blob/main/README.ko.md)

릴리스 워크플로는 버전 태그로 Linux 실행 파일과 OpenAPI 명세를 만들고 Swift·Kotlin·Dart·웹 SDK를 각 저장소에 게시합니다. 서버에는 서비스 릴리스의 실행 파일을 배포하세요. [시작 및 배포 가이드](docs/usage.ko.md) · [서비스 템플릿](templates/core) · [MIT 라이선스](LICENSE)
