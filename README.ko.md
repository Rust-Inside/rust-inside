# Rust Inside

[English](README.md)

비즈니스 로직과 인증·저장을 Rust API 서버 하나에서 처리합니다. Rust Inside는 공개 Rust 함수에서 HTTP 라우트와 클라이언트 SDK를 생성합니다.

```rust
#[rust_inside::server]
pub fn report(context: RpcContext, target_id: String, reason: ReportReason)
    -> Result<ReportReceipt, String>
```

Swift 앱에서 `try await client.report("post-42", .spam)`을 호출하면 `POST /rpc/report` 요청이 Rust 서버로 전송됩니다. 서버가 로그인한 사용자를 확인하고 신고를 저장한 뒤 접수증을 반환합니다. [실행 가능한 신고 예제](examples/rust-report/README.ko.md) · [샘플 Rust 서버 및 플랫폼 SDK](https://github.com/Rust-Inside/sample-rust-core/blob/main/README.ko.md)

릴리스 워크플로는 버전 태그의 커밋에서 Linux 서버 실행 파일과 OpenAPI 명세를 만들고, 지정한 SDK 저장소에 Swift·Kotlin·Dart·웹 패키지를 게시합니다. 운영 서버에는 서비스 저장소의 Releases에서 받은 실행 파일을 배치합니다. [시작 및 배포 가이드](docs/usage.ko.md) · [서비스 템플릿](templates/core) · [MIT 라이선스](LICENSE)
