# mention-contract

`@` 언급과 첨부 source의 계약을 한 번에 고정한다: 글 속 범위(`text.mentions`), 후보를 묻는 읽기와 capability, CLI 항목을 묻는 harness 메시지, plugin의 첨부 source 기여와 backend 메시지·route, 화면 쪽 type. 계약 판과 `@lophn/agent` 판을 이 task가 한 번만 올린다. core와 화면은 그대로 컴파일되고 지나며, 저장과 ACP 투영은 범위를 실어 나른다.

- 단위: mention (wave 1)
- 선행: 없음. 시작 전에 한글 IME spike 결과는 필요 없다(입력칸 task의 조건이다).
- 소유(이 task만 고친다):
  - `packages/protocol/lophn-agent/{content-block,message-content,message-content_test}.ts`
  - `packages/protocol/lophn-agent/content-block_test.ts` (새 file)
  - `packages/protocol/acp/{session,gui-session,mod}.ts`
  - `packages/protocol/acp/mentions.ts` (새 file)
  - `packages/protocol/plugins/{declaration,declaration_test,backend,harness,slots,routes,mod}.ts`
  - `packages/protocol/plugins/attachments.ts` (새 file)
  - `packages/protocol/plugins/contract.lock.json`
  - `packages/core/plugins/backends.ts`
  - `packages/core/lophn-agent/session/{message-body,message-body_test}.ts`
  - `packages/core/main/daemon/wiring/{acp-build,acp-build_test}.ts`
  - `packages/sdk/agent/{acp-types,agent_test}.ts`
  - `packages/sdk/agent/package.json`
  - `packages/core/apps/packages/template/app/{lophn.ts.tmpl,package.json.tmpl,AGENTS.md.tmpl}` (`@lophn/agent` pin 줄만)
  - `tests/support/app/sample/lophn.ts.tmpl` (`@lophn/agent` pin 줄만)
  - `packages/core/agent-workspaces/skills/migrate-sdk/agent-1.26.0.md` (새 file. 판은 아래 "판"을 따른다)
  - `packages/core/agent-workspaces/skills/migrate-sdk/plugin-1.1.0.md` (새 file. 판은 아래 "판"을 따른다)
  - `packages/shell/renderer/conversation/agent-tab-source.ts`
  - `packages/shell/renderer/conversation/mentions/source.ts` (새 file)
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("정한 것", "뼈대를 쓰며 정한 것")
  - roadmap: `project-docs/products/roadmap/at-mention.md` 모양 1·2·4·5, 정한 것 6·7·10
  - architecture: `project-docs/architecture/acp.md`("항목", "대화 밖 session 기능", 지키는 것 7·8, "앱 화면"의 SDK 사본), `project-docs/architecture/agent-chat.md`(지키는 것 1–6 redaction), `project-docs/architecture/plugin.md`("선언과 계약 판", "backend process", "실패와 log", "계약이 바뀔 때"), `project-docs/architecture/harness-gui.md`("adapter 계약", 지키는 것 8·29)
  - skill: `.claude/skills/sdk-note/SKILL.md`(판, pin, 메모, "plugin 계약"), `.claude/skills/flows/SKILL.md`(route를 더한다)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `plugin-contract`, `coding-agent-harness-api`, `harness-host-interface`, `sdk-api`, `project-docs/module-catalog.yaml`의 `packages/protocol`
  - 본보기: `packages/protocol/coding-agent/relay.ts`의 `codingSessionsRewindPreview`(session을 받는 read), `packages/protocol/acp/routes.ts`의 `acpDraft`(session 없는 새 대화), `packages/protocol/plugins/backend.ts`의 `hook`·`hook_result`(묻고 답받는 backend 메시지), `packages/protocol/plugins/harness.ts`의 `harness.rewind_preview`
- 계약:
  - 쓰는 것: `contentBlockSchema`·`contentBlocksSchema`(`content-block.ts`), `contentOfBlocks`·`blocksOfContent`(`message-content.ts`), `ACP_CAPABILITIES`·`acpCapabilitiesSchema`(`acp/session.ts`), `HarnessGuiRun`·`HarnessGuiAdapter`(`acp/gui-session.ts`), `HARNESS_CORE_TO_BACKEND`·`HARNESS_BACKEND_TO_CORE`·`HARNESS_ASK_MS`(`plugins/harness.ts`), `coreToBackendMessageSchema`·`backendToCoreMessageSchema`·`PluginBackendHandlers`(`plugins/backend.ts`), `contributionSchema`(`plugins/declaration.ts`), `SLOTS`·`PLUGIN_ICON_NAMES`·`PluginIcon`(`plugins/slots.ts`), `workspaceSchema`(`lophn-agent/workspaces.ts`), `redactBlocks`(`core/lophn-agent/session/message-body.ts`), `redactBlocks`·`redactDeep`(`wiring/acp-build.ts`. harness 대화의 redactor `codingRedactor`도 `redactDeep`를 쓴다), `pluginContractHash`(`tools/check-sdk-notes.ts`)
  - 내놓는 것(뒤 task 모두가 기댄다. 바꾸려면 lead에게 요청한다):
    - **언급** (`packages/protocol/lophn-agent/content-block.ts`)
      ```ts
      export const MENTION_KINDS = ["file", "folder", "agent", "resource", "skill", "app"] as const;
      export const MENTIONS_MAX = 64;                       // text block 하나의 언급 수
      export const mentionSchema = z.strictObject({
        start: z.number().int().min(0),                     // UTF-16 code unit
        end: z.number().int().min(1),
        source: z.string().min(1).max(200),                 // "file" | "cli" | "plugin.<plugin>.<기여 id>"
        id: z.string().min(1).max(4096),                    // source가 정하는 값
        name: z.string().min(1).max(1024),                  // 범위 자리의 글 그대로
        kind: z.enum(MENTION_KINDS).optional(),             // file·cli만. plugin 언급에는 없다
        uri: z.string().min(1).max(4096).optional(),
        truncated: z.literal(true).optional(),              // 내용 첨부가 잘렸다
      });
      export type Mention = z.infer<typeof mentionSchema>;
      // text block: { type: "text"; text: string; mentions?: Mention[] }  (1..MENTIONS_MAX, 비면 칸을 두지 않는다)
      ```
      - 검사(schema가 한다. 어기면 `invalid_input`): `0 ≤ start < end ≤ text.length`, `start` 오름차순, 겹치지 않음(앞 언급의 `end` ≤ 뒤 언급의 `start`), `text.slice(start, end) === name`. union 갈래에 refine이 서지 않으면 `contentBlocksSchema`와 ACP의 block 배열 쪽에서 같은 함수로 본다.
      - 함수: `fitMentions(text, mentions)`(맞는 것만 남긴다. 하나도 없으면 `undefined`), `blocksTextWithMentions(blocks)`(`blocksText`처럼 글 block을 `"\n"`으로 잇고 범위를 옮긴 `{text, mentions}`).
      - source마다: `file`은 `kind` `file`|`folder`, `id` 절대 경로, `uri` `file://<절대 경로>`, `name`은 찾은 폴더 기준 상대 경로(폴더는 `/`로 끝)이거나 OS에서 붙인 file의 절대 경로. `cli`는 `kind` `agent`|`resource`|`skill`|`app`, `id`는 그것을 낸 adapter만 읽는다. `plugin.<plugin>.<기여 id>`는 내용 첨부이고 `uri`가 같은 메시지의 `resource` block의 `uri`다.
    - **저장 본문** (`message-content.ts`): text part가 `{kind: "text", text, mentions?}`(입력·출력 schema 둘 다). `contentOfBlocks`·`blocksOfContent`가 그대로 옮기고 칸이 없으면 칸을 두지 않는다(같은 block은 같은 bytes). `schema_version`은 1 그대로다(선택 칸 하나라 옛 blob이 그대로 읽힌다).
    - **내용 첨부**: 언급 하나에 `resource` block `{type: "resource", uri, mimeType: "text/plain", text}` 하나가 글 block 뒤에 온다. `uri`는 plugin이 준 `url`(http·https)이고 없으면 `lophn-attachment:<source>/<encodeURIComponent(id)>`다. 같은 `uri`를 가리키는 언급 여럿은 block 하나를 같이 쓴다. 사람 메시지 전체 64 KiB(`MESSAGE_TEXT_CONTENT_MAX_BYTES`)는 그대로다.
    - **redaction**: 저장 앞(`core/lophn-agent/session/message-body.ts`의 `redactBlocks`)과 ACP로 나갈 때(`wiring/acp-build.ts`의 `redactBlocks`와 `redactDeep`. harness 대화의 snapshot·갱신·tool 본문이 이것을 지난다) 글과 각 언급의 `name`을 지금의 redaction으로 거른 뒤 `fitMentions`로 범위가 맞지 않게 된 언급을 뺀다. 글은 그대로 둔다.
    - **capability** (`acp/session.ts`): `mention_items`(그 session이 `mentions/search {source: "cli"}`에 그 CLI의 항목으로 답한다). 선택 칸이고 없으면 false다. lophn agent session meta는 싣지 않는다.
    - **route `mentions/search`** (`packages/protocol/acp/mentions.ts`, `defineRead`, name `SearchMentions`, actors `user`)
      ```ts
      export const MENTION_SEARCH_LIMIT_MAX = 20;
      export const mentionCandidateSchema = z.strictObject({
        id: z.string().min(1).max(4096),
        name: z.string().min(1).max(1024),
        kind: z.enum(MENTION_KINDS),
        uri: z.string().min(1).max(4096).optional(),
        detail: z.string().max(200).optional(),             // 한 줄: file의 폴더, CLI 항목의 설명
      });
      export type MentionCandidate = z.infer<typeof mentionCandidateSchema>;
      input: z.union([
        z.strictObject({ session: idSchema("ses"), source: z.enum(["file", "cli"]),
                         query: z.string().max(200), limit: z.number().int().min(1).max(20) }),
        z.strictObject({ workspace: workspaceSchema.nullable(), source: z.literal("file"),
                         query: z.string().max(200), limit: z.number().int().min(1).max(20) }),
      ])
      output: z.strictObject({ candidates: z.array(mentionCandidateSchema).max(20) })
      errors: ["invalid_input", "unauthorized", "forbidden", "not_found", "unavailable"]
      ```
      답하는 쪽: 그 session이 사는 컴퓨터의 core(화면이 그 컴퓨터의 core에 부른다). `file`은 core의 이름 찾기, `cli`는 그 탭 run의 `mentionItems`(없으면 `{candidates: []}`). 기한을 넘기면 찾은 만큼 답한다. route를 정의하고 flows에 적는 것까지 이 task이고, handler와 `ROUTES`·`REMOTE_ALLOWED_ROUTES` 등록은 `mention-file-search`다.
    - **harness 물음** (`acp/gui-session.ts`, `plugins/harness.ts`)
      ```ts
      HarnessGuiRun.mentionItems?(query: string, limit: number): Promise<MentionCandidate[]>;
      HarnessGuiAdapter.capabilities?: { sessions?: true; rewindPreview?: true; mentionItems?: true };
      // 탭 요청 handler(core의 terminal-agents가 harness-gui에 묻는 길). 선택인 까닭: wave 1은 handler 쪽(harness-gui/index.ts)을 고치지 않는다
      AcpTabHandlers.mentionItems?(terminalId: string, query: string, limit: number): Promise<MentionCandidate[]>;
      // core → harness
      { type: "harness.mention_items", call, run, query: string, limit: number }   // 답은 harness.result, value { items: MentionCandidate[] }
      // harness.register.capabilities에 선택 칸 mention_items?: boolean
      HARNESS_ASK_MS.mention_items = 5_000;
      ```
      `packages/core/plugins/backends.ts`의 `Asked`에 `harness.mention_items`를 더한다.
    - **plugin 기여 `attachment_source`** (`plugins/declaration.ts`, 기계가 가진 plugin만, backend가 있어야 한다: 없으면 선언 검사의 `needs backend`)
      ```ts
      { kind: "attachment_source", id: contributionId, title: titleSchema, icon?: pluginIconSchema, hint?: string /* 1..80, 찾는 칸의 안내 글 */ }
      ```
      slot `conversation.attachment_source`(`plugins/slots.ts`): form `list`, place `add`, owners `["machine"]`, props `z.strictObject({})`. 등록의 `render`는 화면의 `MentionSourceSpec`이다(아래). `CONVERSATION_SLOTS`에는 넣지 않는다(component가 서지 않는다).
    - **backend 메시지** (`plugins/backend.ts`, 상수와 답 schema는 `plugins/attachments.ts`)
      ```ts
      // core → backend
      { type: "attachment_search", call, contribution, query: string, limit: number, deadline_ms: number }
      { type: "attachment_resolve", call, contribution, id: string, deadline_ms: number }
      // backend → core
      { type: "attachment_result", call, result: unknown }
      // core가 검사하는 답
      attachmentSearchAnswerSchema  = { items: { id /*1..512*/, title /*1..200*/, description? /*≤500*/, icon?: PluginIcon }[] /* ≤ limit */ }
      attachmentResolveAnswerSchema = { text: string, title /*1..200*/, url?: string /* http·https */, truncated?: boolean }
      export const ATTACHMENT_SEARCH_MS = 5_000, ATTACHMENT_RESOLVE_MS = 10_000,
                   ATTACHMENT_TEXT_MAX_BYTES = 16_384, ATTACHMENT_ITEMS_MAX = 20;
      // host
      PluginBackendHandlers.attachment_search(message) => { items } | Promise<{ items }>
      PluginBackendHandlers.attachment_resolve(message) => { text, title, url?, truncated? } | Promise<…>
      ```
      `packages/core/plugins/backends.ts`: `Asked`에 둘을 더하고 `attachment_result`가 기다리던 call을 `hook_result`처럼 푼다. backend 쪽 입구(`backend-host.ts`)가 handler를 부르는 것은 `mention-plugin-source`다.
    - **plugin route** (`plugins/routes.ts`, `defineRead`, actors `user`, 사람이 앉은 컴퓨터의 core. handler는 기기 자격을 `forbidden`으로 거절한다)
      ```ts
      pluginsAttachmentSearch  // plugins/attachment_search, name SearchPluginAttachments
        input  { plugin: pluginIdSchema, contribution: contributionIdSchema, query: string /*≤200*/, limit: 1..20 }
        output { items: { id, title, description?, icon? }[] }
      pluginsAttachmentResolve // plugins/attachment_resolve, name ResolvePluginAttachment
        input  { plugin, contribution, id: string /*1..512*/ }
        output { text: string, title: string, uri: string, truncated: boolean }   // core가 16 KiB(UTF-8, 글자 경계)에서 자르고 uri를 정한다
      errors: ["invalid_input", "unauthorized", "forbidden", "not_found", "unavailable"]
      ```
      실패 한 줄의 자리는 `attachment:<기여 id>`다(기한 `contract`/`timeout`, 꼴 `contract`/`result_invalid`, 던짐 `plugin`/`handler_threw`).
    - **화면 type** (`packages/shell/renderer/conversation/agent-tab-source.ts`): `BodyPart`의 text 갈래와 `QueuedView`에 `mentions?: readonly Mention[]`, `AgentTabSource.mentions?(session: string | null, input: { source: "file" | "cli"; query: string; limit: number }): Promise<SourceResult<readonly MentionCandidate[]>>`(null이면 아직 없는 새 대화라 source가 `workspace`로 묻는다), `editQueued(queued, text, mentions?: readonly Mention[])`.
    - **source 등록 type** (`packages/shell/renderer/conversation/mentions/source.ts`, type만)
      ```ts
      export const MENTION_SOURCE_SLOT = "conversation.attachment_source";
      export type MentionChoice = { id: string; name: string; kind?: MentionKind; uri?: string; detail?: string; icon?: PluginIcon };
      export type MentionContent = { text: string; title: string; uri: string; truncated: boolean };
      export type MentionSourceContext = {
        session: string | null;                  // 이 대화의 session. 첫 말 전이면 null
        meta: AcpSessionMeta | null;
        source: Pick<AgentTabSource, "mentions">;
      };
      export interface MentionSourceSpec {
        id: string;                              // "file" | "cli" | "plugin.<plugin>.<기여 id>"
        title: string;
        icon: PluginIcon;
        hint: string | null;
        menu: "inline" | "picked";               // inline: `@` 뒤 글로 바로 거른다(file, cli). picked: 한 줄로 서고 고른 뒤에 찾는다(plugin)
        way: "reference" | "content";            // content면 고를 때 resolve한다
        available(ctx: MentionSourceContext): boolean;
        search(ctx: MentionSourceContext, query: string, limit: number, signal: AbortSignal): Promise<SourceResult<readonly MentionChoice[]>>;
        resolve?(ctx: MentionSourceContext, choice: MentionChoice, signal: AbortSignal): Promise<SourceResult<MentionContent>>;
      }
      // 내장 등록의 contribution은 "builtin:file", "builtin:cli"다.
      ```
    - **판**: 시작할 때 main의 `PLUGIN_CONTRACT_VERSION`과 `packages/sdk/agent/package.json`을 다시 읽는다. 1.0.0과 1.25.0이면 계약 1.1.0(`plugin-1.1.0.md`, Previous 1.0.0, Breaking no)과 `@lophn/agent` 1.26.0(`agent-1.26.0.md`, Previous 1.25.0, Breaking no). 계획 `app-declaration`이 먼저 올라가 2.0.0과 2.0.0이면 2.1.0과 2.1.0이고 메모 file 이름과 `Previous`를 그 판으로 쓴다(소유의 메모 file 이름도 같이 바뀐다). `contract.lock.json`의 `version`·`sha256`, 지원 하한(`lophn.supported_from`)은 그대로다(칸 더하기).

`content-block.ts`에 언급 schema와 검사·두 함수를 두고, 저장 본문과 SDK 사본(`acp-types.ts`, `agent_test.ts`의 양쪽 대입)이 같은 칸을 갖게 한다. redaction 두 곳이 언급을 거르고 맞지 않는 것을 뺀다. ACP capability 선택 칸, `acp/mentions.ts`의 candidate와 route, harness 물음(type, 메시지, 기한, `Asked`), plugin 기여·slot·backend 메시지·답 schema·route 둘을 더한다. 계약 hash가 바뀌므로 판을 올리고 lock과 메모 둘을 쓰고 `@lophn/agent` pin을 고친다(`sdk-note`의 grep, `package-lock.json`은 등록할 것). 화면 쪽은 type만 더한다: 구현(`mentions` 읽기, source 등록, 칩)은 wave 2다. 새 route 셋은 flows에 적는다(`flows` skill). 위험 test 후보: 범위 검사의 거절 표, redaction이 글 길이를 바꿔 어긋난 언급만 빠지고 맞는 언급과 글은 남는다(저장 앞과 ACP 밖 둘), `contentOfBlocks`→`blocksOfContent`가 언급을 그대로 돌리고 같은 block은 같은 bytes, backend 없는 `attachment_source`는 선언 검사에서 떨어진다.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`, `package-lock.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(고른 판 번호 포함)
- 넘길 줄: 컴파일하려고 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
