# ShotForge 🎬

OpenRouter API 하나로 돌아가는 **Higgsfield 스타일 AI 영상 스튜디오**입니다.
설치할 패키지가 없습니다. Node.js 20 이상만 있으면 됩니다.

▶ 카메라 무빙 미리보기 시연 영상: [docs/preview-demo.mp4](docs/preview-demo.mp4)

## 주요 기능

| 기능 | 설명 |
|---|---|
| **카메라 무빙 프리셋 27종** | 돌리 인/아웃, 크래시 줌, 돌리 줌(버티고), 360° 오빗, FPV 드론, 불릿 타임, 크레인, 휩 팬, 스노리캠 등. 2개까지 순서대로 연결됩니다. |
| **움직이는 미리보기** | 카드에 마우스를 올리면 하늘·산·마을·인물·전경으로 된 미니 장면을 가상 카메라가 실제로 촬영해 보여줍니다. 레이어마다 깊이가 달라서 원근 시차·심도·모션블러가 계산되므로, 돌리 인(카메라 이동)과 줌(렌즈)의 차이까지 눈으로 보입니다 (`public/preview.js`). 위쪽 큰 화면은 지금 고른 무빙·이펙트·스타일 조합을 이어서 재생합니다. 카드마다 한국어 설명도 붙어 있습니다. |
| **이펙트 14종 · 스타일 10종** | 슬로우 모션, 분해, 공중부양, 폭발, 글리치 같은 이펙트와 시네마틱, 애니메, 누아르, VHS, UGC 같은 스타일 |
| **텍스트 → 영상** | `/videos` 모델 목록에 있는 모델을 모두 쓸 수 있습니다 (Veo 3.1, Seedance, Grok Imagine, Wan 등). |
| **이미지 → 영상** | 시작 프레임 (`frame_type: first_frame`) |
| **시작·끝 프레임 전환** | 끝 프레임 (`last_frame`) |
| **레퍼런스 이미지** | 캐릭터와 스타일을 맞추는 참고 이미지, 최대 4장 (`input_references`) |
| **이어서 만들기** | 완성된 영상의 마지막 프레임을 캡처해 다음 샷의 시작 프레임으로 씁니다. 여러 샷을 이어 붙인 시퀀스를 만들 수 있습니다. |
| **이미지 생성** | `/images` API로 키 비주얼을 만들고 **"영상으로 만들기"** 버튼 한 번으로 바로 애니메이션을 입힙니다. |
| **립싱크 · 토킹 아바타** | 인물 사진과 음성 파일을 넣습니다 (`audio_url` 레퍼런스, 현재 Seedance 2.x 계열만 지원). |
| **프롬프트 강화** | 한국어 아이디어와 선택한 프리셋을 LLM이 시네마틱한 영어 프롬프트로 다시 씁니다. |
| **변형 생성** | 한 번에 1~4개를 생성합니다. 시드를 지정하면 seed, seed+1 … 순서로 들어갑니다. |
| **예상 비용 · 실제 비용** | 예상 비용은 `/videos/models`의 `pricing_skus`(초당 단가)로 계산하고, 실제 비용은 OpenRouter가 보고한 `usage.cost`를 표시합니다. |
| **라이브러리** | 필터, 검색, 즐겨찾기, 리믹스(설정 불러오기), 재시도, 다운로드, 누적 비용 |
| **백그라운드 작업** | 서버가 폴링합니다. 브라우저를 닫아도 계속 진행되고, 서버를 재시작해도 작업을 이어서 추적합니다. |

## 실행

```bash
cd shotforge
cp .env.example .env      # OPENROUTER_API_KEY 입력 (또는 UI 설정 화면에서 입력)
npm start                 # → http://127.0.0.1:3000
```

**API 키 없이 먼저 체험**해 볼 수 있습니다. 가짜 OpenRouter 서버를 띄워 UI 전체 흐름을 돌려봅니다.

```bash
npm run dev:mock          # 목 서버(4010) + 앱(3000). 비용 0
npm test                  # API 통합 테스트 (목 서버 사용)
```

## 구조

```
server.js                 HTTP 서버 · API 라우트 · 백그라운드 폴러 (의존성 없음)
lib/openrouter.js         OpenRouter 클라이언트 (videos / images / chat)
lib/presets.js            카메라·이펙트·스타일 프리셋과 프롬프트 합성 (브라우저와 공유)
lib/pricing.js            pricing_skus 기반 비용 추정 (브라우저와 공유)
lib/store.js              data/db.json + data/media/ 파일 저장소
public/                   프론트엔드 (바닐라 JS, 빌드 없음)
mock/mock-openrouter.js   테스트용 가짜 OpenRouter
test/api.test.js          통합 테스트
```

### OpenRouter 영상 API 흐름

```
POST /api/v1/videos                    { model, prompt, duration, resolution, aspect_ratio,
                                         generate_audio, seed, frame_images[], input_references[] }
                                       → { id, polling_url, status: "pending" }
GET  /api/v1/videos/{id}               → { status: pending|in_progress|completed|failed|cancelled|expired,
                                           usage: { cost }, error }
GET  /api/v1/videos/{id}/content?index=0   (Bearer 인증) → mp4
GET  /api/v1/videos/models             → 모델별 지원 해상도/비율/길이 + pricing_skus
```

## 참고한 오픈소스

- [sarthakdev14/higgsfield_clone](https://github.com/sarthakdev14/higgsfield_clone): OpenRouter 기반 Higgsfield 클론. 영상·이미지 요청 필드(`frame_images`, `input_references`, `audio_url`)와 모델 목록 구조를 참고했습니다.
- [crmne/ruby_llm](https://github.com/crmne/ruby_llm) `providers/openrouter/videos.rb`: 작업 상태 값과 content 다운로드 방식
- [gridaco/grida](https://github.com/gridaco/grida) `video-models.ts`: polling_url 도메인 검증, `unsigned_urls` 대신 인증된 content 엔드포인트만 사용
- [spinabot/brigade](https://github.com/spinabot/brigade), [anomalyco/models.dev](https://github.com/anomalyco/models.dev): 제출→폴링→다운로드 흐름과 `pricing_skus` 단위(USD/초)

코드는 위 저장소를 복사하지 않고 새로 작성했습니다.

## 주의

- API 키는 `data/db.json`(또는 `.env`)에만 저장되고 브라우저로는 마스킹된 값만 전달됩니다. 기본 바인딩은 `127.0.0.1`입니다. `HOST=0.0.0.0`으로 외부에 열면 누구나 내 키로 생성할 수 있으니 주의하세요.
- 모델마다 지원하는 파라미터가 다릅니다. 길이·해상도·비율 선택지는 모델 목록 API가 알려주는 값으로 자동으로 바뀝니다. 지원하지 않는 값을 보내면 OpenRouter가 에러를 돌려주고, 그 메시지가 카드에 그대로 표시됩니다.
- 카메라 무빙은 별도 API 파라미터가 아니라 **촬영 용어로 된 프롬프트 지시문**으로 들어갑니다. 결과는 모델에 따라 차이가 있습니다. "최종 프롬프트 미리보기"에서 실제로 전송되는 문장을 확인할 수 있습니다.
