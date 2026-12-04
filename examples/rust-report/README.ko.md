# Rust 신고 서버와 Swift 호출 예제

[English](README.md)

Swift에서 `client.report("post-42", .spam)`을 호출합니다. Rust 서버는 사용자를 인증하고 신고를 SQLite에 저장한 뒤 접수증을 돌려줍니다.

저장소 루트에서 실행하세요. Rust 안정 버전, Node.js 22 이상, Python 3, Swift 6 이상, curl이 필요합니다.

```sh
bash examples/rust-report/verify.sh
```

생성된 라우트, Swift SDK, OpenAPI 명세와 DB를 보관하려면 스크립트에 빈 디렉터리를 인자로 넘기세요. [API](src/api.rs) · [서버](src/main.rs) · [저장](src/server/mod.rs)
