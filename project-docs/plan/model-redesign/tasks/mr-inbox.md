# mr-inbox

`follow_up_items` 중복 적재를 upsert·자동 해제로 바꾸고, 일상 시스템 공지를 초기 읽음 처리하며, Inbox에서 `Follow-ups`를 전용 탭으로 분리하고 멀티머신 시스템 공지·후속 조치를 병합한다.

- 단위: mr-inbox (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/follow-ups/`
  - `packages/core/apps/notices/`
  - `packages/core/main/daemon/wiring/cascade.ts`
  - `packages/shell/renderer/desktop/connection/waiting/`
  - `packages/design/i18n/catalog/data.ts`
  - `project-docs/flows/areas/inbox.yaml`
  - `project-docs/flows/tests/{apps,follow-ups}.yaml`
- 읽을 것:
  - architecture: `project-docs/architecture/app-notice.md`, `project-docs/architecture/attention.md`

## 할 일

1. `follow_up_items` 열기 시 동일 `(kind, subject_id, open)` 항목을 최신 내용으로 upsert하고 `release_activated` 시 열린 `app_sdk` 항목을 닫는다.
2. `lophn_updated`, `release_activated`, `app_data_migrated`는 생성 시 `read_at`을 채워 `History`에만 남긴다.
3. Inbox에서 `finished` 중복 행을 걷어내고 `Follow-ups` 탭을 분리하며 멀티머신 동일 시스템 공지·후속 조치를 한 줄로 묶는다.

## 끝남

- `npm run check` 및 renderer build 통과.
