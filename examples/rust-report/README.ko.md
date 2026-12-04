# Rust 서버와 Swift 앱의 신고 규칙

[English](README.md)

내 글은 신고할 수 없습니다. Swift 앱과 Rust 서버는 같은 [`can_report` 함수](policy/src/lib.rs)를 실행합니다. 앱은 피드에서 받은 사용자·작성자 ID로 신고 가능 여부를 판단하고, 서버는 인증된 사용자와 DB의 현재 작성자로 다시 검사한 뒤 신고를 저장합니다.

## 서버 실행

Rust 안정 버전을 설치한 뒤 저장소 루트에서 실행하세요.

```sh
cd examples/rust-report
cp .env.example .env
```

`.env`에 SQLite 파일 주소와 `SAMPLE_API_TOKEN`을 입력하세요. 기본 주소는 `sqlite://./reports.sqlite`입니다. 토큰은 `openssl rand -hex 32`로 만들 수 있습니다. 값을 저장한 뒤 서버를 실행하세요.

```sh
cargo run --locked
```

첫 실행이 DB 파일, 테이블, 예제 게시물을 만들고 `http://127.0.0.1:8080`에서 요청을 받습니다. 다시 실행해도 저장된 신고는 유지됩니다. 샘플 토큰 한 개는 사용자 `martin`과 연결됩니다.

## 신고에 사진·동영상 첨부

서버의 `.env`에서 허용할 확장자를 지정하고 서버를 재시작하세요. 연결된 앱은 다음 첨부 시 서버 설정을 다시 조회합니다.

```dotenv
REPORT_IMAGE_EXTENSIONS=jpg,jpeg,png
REPORT_VIDEO_EXTENSIONS=mp4
```

사진은 `jpg`, `jpeg`, `png`, `webp`, 동영상은 `mp4`, `mov` 중에서 선택합니다. 값을 비우면 해당 종류의 첨부가 꺼집니다. 파일 한도는 16 MiB입니다. 서버는 사진을 디코딩하고 동영상의 컨테이너와 영상 트랙을 검사한 뒤, 본인의 신고 접수번호에 원본을 저장합니다.

앱에서는 v0.5.0 SDK의 `uploadPolicy()`로 허용 형식을 조회하고, `uploadAttachment`에 신고 접수번호와 파일을 넘깁니다.

인증된 `GET /v1/upload-policy`가 두 목록과 `max_bytes`를 반환합니다. 신고 접수 후 아래처럼 파일을 보낼 수 있습니다. 성공하면 HTTP 201과 `attachment_id`를 받습니다.

```sh
curl -fsS -H "Authorization: Bearer $SAMPLE_API_TOKEN" -H 'Content-Type: application/octet-stream' \
  --data-binary @photo.jpg "http://127.0.0.1:8080/v1/reports/$REPORT_ID/attachments?filename=photo.jpg"
```

## Swift SDK까지 검증

macOS에서 Xcode, rustup, Node.js 22 이상, Python 3, Swift 6 이상, curl을 준비하고 저장소 루트에서 실행하세요.

```sh
bash examples/rust-report/verify.sh
```

스크립트가 컴파일한 Rust 규칙을 Swift SDK에 포함합니다. 앱에서는 같은 클라이언트의 `canReport`로 확인하고 `report`로 서버에 접수합니다. 예제는 본인 글 `post-own`을 건너뛰고 다른 사람의 `post-42`만 신고합니다. 검증은 앱을 건너뛰고 보낸 본인 글 신고가 HTTP 403인지, SQLite에 접수증 한 건만 남았는지도 확인합니다.

빈 디렉터리를 인자로 넘기면 생성한 SDK와 DB를 보관합니다. [Swift 호출부](swift-example/Sources/RpcExample/main.swift) · [서버 검사와 저장](store/src/lib.rs)
