# Rust 신고 서버와 Swift 호출 예제

[English](README.md)

Swift에서 `client.report("post-42", .spam)`을 호출하면 Rust 서버가 요청을 인증하고 SQLite에 신고를 저장한 뒤 접수증을 반환합니다. 안정 버전 Rust, Node.js 22 이상, Python 3, Swift 6 이상 및 curl을 준비한 뒤 저장소 루트에서 실행하세요.

```sh
bash examples/rust-report/verify.sh
```

선택 인자로 빈 출력 디렉터리를 넘기면 생성된 라우트, Swift SDK, OpenAPI 명세와 DB 파일을 확인할 수 있습니다. [API](src/api.rs) · [서버](src/main.rs) · [저장](src/server/mod.rs)
