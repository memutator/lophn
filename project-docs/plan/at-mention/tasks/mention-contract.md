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
    - **판**: 시작할 때 main의 `PLUGIN_CONTRACT_VERSION`과 `packages/sdk/agent/package.json`을 다시 읽는다. 1.0.0과 1.25.0이면 계약 1.1.0(`plugin-1.1.0.md`, Previous 1.0.0, Breaking no)과 `@lophn/agent` 1.26.0(`agent-1.26.0.md`, Previous 1.25.0, Breaking no). 계획 `app-declaration`이 먼저 올라가 2.0.0과 2.0.0이면 2.1.0과 2.1.0이고 메모 file 이름과 `Previous`를 그 판으로 쓴다(소유의 메모 file 이름도 같이 바뀐다). 계약 hash가 바뀌므로 `PLUGIN_CONTRACT_VERSION`을 올리고(칸 더하기라 minor) `contract.lock.json`의 `version`과 `sha256`을 새 판과 `node tools/check-sdk-notes.ts`가 찍는 hash로 고치고 plugin 메모를 쓴다. `@lophn/agent`의 지원 하한(`lophn.supported_from`)은 그대로다(칸 더하기).

`content-block.ts`에 언급 schema와 검사·두 함수를 두고, 저장 본문과 SDK 사본(`acp-types.ts`, `agent_test.ts`의 양쪽 대입)이 같은 칸을 갖게 한다. redaction 두 곳이 언급을 거르고 맞지 않는 것을 뺀다. ACP capability 선택 칸, `acp/mentions.ts`의 candidate와 route, harness 물음(type, 메시지, 기한, `Asked`), plugin 기여·slot·backend 메시지·답 schema·route 둘을 더한다. 계약 hash가 바뀌므로 판을 올리고 lock과 메모 둘을 쓰고 `@lophn/agent` pin을 고친다(`sdk-note`의 grep, `package-lock.json`은 등록할 것). 화면 쪽은 type만 더한다: 구현(`mentions` 읽기, source 등록, 칩)은 wave 2다. 새 route 셋은 flows에 적는다(`flows` skill). 위험 test 후보: 범위 검사의 거절 표, redaction이 글 길이를 바꿔 어긋난 언급만 빠지고 맞는 언급과 글은 남는다(저장 앞과 ACP 밖 둘), `contentOfBlocks`→`blocksOfContent`가 언급을 그대로 돌리고 같은 block은 같은 bytes, backend 없는 `attachment_source`는 선언 검사에서 떨어진다.

## 할 일

1. **판을 다시 읽는다.** main의 `packages/protocol/plugins/declaration.ts`의 `PLUGIN_CONTRACT_VERSION`(2026-11-30에 `"1.0.0"`)과 `packages/sdk/agent/package.json`의 `version`(`"1.25.0"`)을 읽고 둘 다 다음 minor를 고른다: 1.0.0·1.25.0이면 계약 1.1.0과 `@lophn/agent` 1.26.0. 다른 판이면(계획 `app-declaration`이 먼저 올라감) 그 다음 minor를 쓰고 아래 13·14의 메모 file 이름과 `Previous:`를 그 판으로 바꾼다. 고른 판을 보고의 "정한 것"에 적는다. 근거: 위 "판", README "다른 계획과", orchestrate "같은 SDK package의 판을 올리는 계획 둘".
2. **언급 schema** (`packages/protocol/lophn-agent/content-block.ts`): `MENTION_KINDS`, `MentionKind`(`(typeof MENTION_KINDS)[number]`), `MENTIONS_MAX`, `mentionSchema`, `Mention`을 "내놓는 것" 그대로 더한다. `contentBlockSchema`의 text 갈래를 `z.strictObject({ type, text, mentions: z.array(mentionSchema).min(1).max(MENTIONS_MAX).optional() })`로 넓히고 검사 함수 하나(`end ≤ text.length`, `start < end`, `start` 오름차순, 앞 `end` ≤ 뒤 `start`, `text.slice(start, end) === name`)를 그 갈래에 `superRefine`으로 단다. zod 4.6.5의 refine은 같은 object schema를 돌려주므로 `discriminatedUnion` 갈래로 선다. 막히면 같은 함수를 `contentBlocksSchema`와 `contentBlockSchema` 배열을 쓰는 두 곳(`packages/protocol/events/agent.ts`의 `body`, `packages/protocol/acp/items.ts`의 `content`)에 단다. 근거: "내놓는 것" 언급의 검사. code: ACP 입력(`acp/input.ts`), ACP 항목(`acp/items.ts`), ledger event(`events/agent.ts`), a2a·mail이 모두 이 schema를 써서 한 곳의 검사가 모든 길을 덮는다.
3. **두 함수** (같은 file): `fitMentions(text, mentions)`(검사를 지나는 것만 순서대로 남기고 하나도 없으면 `undefined`)와 `blocksTextWithMentions(blocks)`(`blocksText`처럼 text block만 `"\n"`으로 잇고 뒤 block의 범위를 앞 글 길이+1만큼 민다. 언급이 없으면 `mentions` 칸이 없다). 근거: "내놓는 것" 함수. 쓰는 곳: redaction(아래 5·6), `mention-bubbles`의 `QueuedView`, adapter.
4. **저장 본문** (`packages/protocol/lophn-agent/message-content.ts`): 사람 메시지의 text part에 `mentions` 선택 칸을 더한다. 입력 쪽은 새 `userTextPartInputSchema`(= `textPartInputSchema` + `mentions`)를 `messagePartInputSchema`에 쓰고 `agentPartInputSchema`·`machinePartInputSchema`는 `textPartInputSchema` 그대로 둔다(답은 범위를 내지 않는다). 읽기 쪽 `messagePartSchema`의 text 갈래에도 칸을 적는다: `z.object`라 적지 않으면 읽을 때 칸이 말없이 빠진다(저장한 범위를 잃는다). `contentOfBlocks`·`blocksOfContent`의 `"text"` 갈래가 칸이 있을 때만 옮긴다(`resource_link`의 `mimeType`처럼). `schema_version`은 1이다. 근거: "내놓는 것" 저장 본문, 그 file의 "같은 block은 항상 같은 바이트" 주석.
5. **저장 앞 redaction** (`packages/core/lophn-agent/session/message-body.ts`의 `redactBlocks`): text 갈래에서 글과 언급마다 `name`·`id`·`uri`(있으면)를 `safe`로 거르고(하나라도 null이면 지금처럼 null), `fitMentions(거른 글, 거른 언급)`의 결과를 싣는다(`undefined`면 칸을 뺀다). 뒤의 `userContentBlocksSchema` 다시 보기가 그대로 지난다. 근거: roadmap 모양 1 "범위가 글과 맞지 않으면 그 언급은 버리고 글은 둔다", `agent-chat.md` 지키는 것의 redaction. code: 이 함수가 `resource`의 `uri`도 거른다.
6. **ACP로 나갈 때 redaction** (`packages/core/main/daemon/wiring/acp-build.ts`): `redactBlocks`의 `"text"` 갈래가 글과 언급의 `name`을 `env.redact`로 거르고 `fitMentions`로 맞춘다. `redactDeep`은 object를 다 거른 뒤 그것이 `type: "text"`이고 `text`가 string이고 `mentions`가 배열이면 `fitMentions`로 다시 맞춘다(칸이 비면 뺀다). 근거: `harness-gui.md` 지키는 것 29. code: harness 대화의 snapshot·update·tool 본문은 `wiring/terminal-agents.ts`의 `codingRedactor`가 `redactDeep`로 거른다.
7. **ACP capability** (`packages/protocol/acp/session.ts`): `ACP_CAPABILITIES`에 넣지 않고 `acpCapabilitiesSchema`를 `.extend({ mention_items: z.boolean().optional() })`로 넓힌다(주석: 그 session이 `mentions/search {source: "cli"}`에 그 CLI의 항목으로 답한다). 근거: "내놓는 것" capability. code: `acp-build.ts`의 `capabilitiesOf`가 `ACP_CAPABILITIES` 전부를 lophn session에 켜고, 다섯 adapter와 fake source가 capability 객체를 칸마다 채운다. 목록에 넣으면 lophn session이 `mention_items: true`가 되고 객체 모두를 고쳐야 한다.
8. **route `mentions/search`** (새 file `packages/protocol/acp/mentions.ts`): `MENTION_SEARCH_LIMIT_MAX`, `mentionCandidateSchema`, `MentionCandidate`, `mentionsSearch`(`defineRead`, resource `mentions`, method `search`, name `SearchMentions`, actors `["user"]`, errors 그대로). import는 `acp/routes.ts`와 같은 꼴(`../base/route.ts`, `../base/ids.ts`, `../lophn-agent/workspaces.ts`의 `workspaceSchema`)에 `../lophn-agent/content-block.ts`의 `MENTION_KINDS`. `packages/protocol/acp/mod.ts`에 `export * from "./mentions.ts"`. `packages/protocol/registry.ts`의 `ROUTES`와 `packages/protocol/remote/allowlist.ts`의 `REMOTE_ALLOWED_ROUTES`에는 넣지 않는다(handler와 같이 `mention-file-search`가 등록할 것으로 낸다). 근거: "내놓는 것" route, 본보기 `acpDraft`·`codingSessionsRewindPreview`.
9. **harness 물음.** `packages/protocol/acp/gui-session.ts`: `import type { MentionCandidate } from "./mentions.ts"`(이 file은 shell main tsc가 읽어 type만 import한다, 머리 주석), `HarnessGuiRun.mentionItems?`, `HarnessGuiAdapter.capabilities`의 `mentionItems?: true`, `AcpTabHandlers.mentionItems?`. `packages/protocol/plugins/harness.ts`: `HARNESS_ASK_MS.mention_items: 5_000`, `HARNESS_CORE_TO_BACKEND`에 `z.strictObject({ type: z.literal("harness.mention_items"), call, run, query: z.string().max(200), limit: z.number().int().min(1).max(MENTION_SEARCH_LIMIT_MAX) })`, `harness.register`의 `capabilities`에 `mention_items: z.boolean().optional()`. `packages/core/plugins/backends.ts`의 `Asked`에 `"harness.mention_items"`. 그 메시지를 주고받는 곳(`packages/core/harness-gui/messages/`, `packages/core/plugins/harness/`)은 고치지 않는다(wave 3 `mention-cli-items`). 근거: "내놓는 것" harness 물음, `harness-gui.md` 지키는 것 8, README "선택 칸이라야 계약 1.0으로 쓴 plugin harness가 그대로 지난다".
10. **plugin 기여와 slot.** `packages/protocol/plugins/declaration.ts`: `contributionSchema`에 `z.strictObject({ kind: z.literal("attachment_source"), id: contributionIdSchema, title: titleSchema, icon: pluginIconSchema.optional(), hint: z.string().min(1).max(80).optional() })`. `appContributionSchema`에는 넣지 않는다(앱 source는 범위 밖). `checkDeclaration`의 `needsBackend`에 `contribution.kind === "attachment_source"`. `packages/protocol/plugins/slots.ts`의 `SLOTS`에 `"conversation.attachment_source": { form: "list", place: "add", owners: ["machine"], props: z.strictObject({}) }`(주석: 등록의 `render`는 화면의 `MentionSourceSpec`이고 component가 서지 않는다). `CONVERSATION_SLOTS`에는 넣지 않는다. 근거: "내놓는 것" plugin 기여, `plugin.md` "선언과 계약 판".
11. **backend 메시지.** 새 file `packages/protocol/plugins/attachments.ts`: 상수 넷(`ATTACHMENT_SEARCH_MS`, `ATTACHMENT_RESOLVE_MS`, `ATTACHMENT_TEXT_MAX_BYTES`, `ATTACHMENT_ITEMS_MAX`)과 `attachmentSearchAnswerSchema`, `attachmentResolveAnswerSchema`(`url`은 http·https만 받는다). `packages/protocol/plugins/backend.ts`: `coreToBackendMessageSchema`에 `attachment_search`·`attachment_resolve`, `backendToCoreMessageSchema`에 `attachment_result`, `PluginBackendHandlers`에 `attachment_search`·`attachment_resolve`(답이 `attachment_result`의 `result`가 된다). `packages/protocol/plugins/mod.ts`에 `export * from "./attachments.ts"`. `packages/core/plugins/backends.ts`: `Asked`에 두 type, 받은 메시지 switch에 `attachment_result` 갈래(`hook_result`처럼 기다리던 call의 timer를 지우고 `ok(result)`로 푼다). `packages/core/plugins/backend-host.ts`(backend 쪽 입구)는 고치지 않는다: switch에 `default`가 있어 새 type이 그대로 지난다(wave 3). 근거: "내놓는 것" backend 메시지, `plugin.md` "backend process"·"실패와 log". code: `backends.ts`의 `fail` 갈래가 `call`로 기다리던 물음을 이미 끝낸다.
12. **plugin route** (`packages/protocol/plugins/routes.ts`): `pluginsAttachmentSearch`(`plugins/attachment_search`, name `SearchPluginAttachments`)와 `pluginsAttachmentResolve`(`plugins/attachment_resolve`, name `ResolvePluginAttachment`)를 `defineRead`, actors `["user"]`로 "내놓는 것" 그대로 더하고 `PLUGIN_ROUTES`에 넣는다. core가 받는 목록(`packages/protocol/registry.ts`의 `ROUTES`)에는 handler와 같이 `mention-plugin-source`가 넣는다. 근거: "내놓는 것" plugin route. code: `PLUGIN_ROUTES`는 `ALL_ROUTES`를 지나 창의 allowlist(`packages/shell/main/desktop/core/allowlist.ts`, read는 다 받는다)에만 들고 core가 여는 route는 `registry.ts`의 `ROUTES`다. 그래서 wave 3 전에 창이 불러도 core는 모르는 경로로 답하고, handler 없는 route가 core에 서지 않는다.
13. **SDK 사본과 `@lophn/agent` 판.** `packages/sdk/agent/acp-types.ts`: zod 없는 `Mention` type, `ContentBlock`의 text 갈래 `mentions?: Mention[] | undefined`, `AcpCapabilities`의 `mention_items?: boolean | undefined`(이 file의 선택 칸 꼴 `mimeType?: string | undefined`를 따른다). `packages/sdk/agent/agent_test.ts`의 `same<Same<…>>()` 줄이 지나면 그 file은 고치지 않는다. 판: `packages/sdk/agent/package.json`의 `version` 1.26.0(`lophn.supported_from` 1.1.0 그대로), pin 넷 `packages/core/apps/packages/template/app/lophn.ts.tmpl`(32줄 `sdk_dependencies`), `package.json.tmpl`(14줄 `file:.lophn/sdk/agent/…`), `AGENTS.md.tmpl`(59줄 guide 경로), `tests/support/app/sample/lophn.ts.tmpl`(61줄). 새 메모 `packages/core/agent-workspaces/skills/migrate-sdk/agent-1.26.0.md`(`agent-1.25.0.md`를 본뜬다. `Previous: 1.25.0`, `Breaking: no`. text block의 선택 칸 `mentions`와 session capability `mention_items`가 생겼다, 앱이 할 것은 없다, `useAgentSession`의 상태를 읽는 앱은 칸을 무시해도 된다. 지침 글이 바뀌지 않아 `## Instruction diff`가 없다). 루트에서 `npm install`로 `package-lock.json`의 `packages/sdk/agent` 판을 맞춘다(등록할 것). 근거: `.claude/skills/sdk-note/SKILL.md` 1–4, `acp-types.ts` 머리 주석(사본이 정본과 같은지 `agent_test.ts`가 본다), `tools/check-sdk-notes.ts`의 `PIN`.
14. **plugin 계약 판.** `PLUGIN_CONTRACT_VERSION`을 1.1.0으로. `node tools/check-sdk-notes.ts`가 찍는 새 hash로 `packages/protocol/plugins/contract.lock.json`을 `{"version": "1.1.0", "sha256": "<새 hash>"}`로 고친다(`tools/check-sdk-notes.ts`의 `checkPluginLock`이 lock의 판과 hash를 `PLUGIN_CONTRACT_VERSION`·`pluginContractHash()`와 견준다). 새 메모 `packages/core/agent-workspaces/skills/migrate-sdk/plugin-1.1.0.md`(`# plugin contract 1.1.0`, `Previous: 1.0.0`, `Breaking: no`. plugin이 쓰는 이름만: `plugin.json`의 `attachment_source` 기여 칸, `host.on("attachment_search" | "attachment_resolve", …)`과 답의 꼴·기한 5초·10초·항목 20개·글 16 KiB, `harness.mention_items`와 `harness.register`의 `capabilities.mention_items`, ACP text block의 `mentions`(plugin harness의 `harness.input`과 `conversation.*` slot의 `item`에 실린다), 계약 1.0.0으로 쓴 plugin은 그대로 실린다. `plugin.json` 기여 한 줄과 handler 하나의 짧은 예). `## Instruction diff`는 wave 3 `mention-plugin-source`가 같은 file에 덧붙인다. 근거: `sdk-note` "plugin 계약", README "순서와 소유".
15. **화면 type.** `packages/shell/renderer/conversation/agent-tab-source.ts`: `BodyPart` text 갈래와 `QueuedView`에 `readonly mentions?: readonly Mention[]`, `AgentTabSource.mentions?(…)`, `editQueued(queued, text, mentions?)`. 지금 구현(`agent-tab-core-source.ts`, `agent-tab-gui-source.ts`, `agent-tab-fake-source.ts`)은 인자 둘로도 type을 지나므로 고치지 않는다(wave 2 `mention-composer`의 소유다). 새 file `packages/shell/renderer/conversation/mentions/source.ts`에 "내놓는 것"의 type과 `MENTION_SOURCE_SLOT`만 둔다. 근거: "내놓는 것" 화면 type·source 등록 type.
16. **flows.** `project-docs/flows/areas/sessions.yaml`(entry `packages/protocol/acp/`가 이 area다)에 `route:mentions/search`를 가진 flow 하나, `project-docs/flows/areas/plugins.yaml`에 `route:plugins/attachment_search`·`route:plugins/attachment_resolve`를 가진 flow를 쓴다. handler가 아직 없으므로 `code`는 정의 file(`packages/protocol/acp/mentions.ts`, `packages/protocol/plugins/routes.ts`), steps는 "내놓는 것"의 답하는 쪽, outcome은 `ok` 하나, 선언한 code는 `declared_only`, `unclear`에 "handler는 `mention-file-search`(`mention-plugin-source`)가 단다"를 쓴다. 새 test file `packages/protocol/lophn-agent/content-block_test.ts`를 `project-docs/flows/tests/libs-tooling.yaml`에 올린다(`covers: []`, note). `node tools/flows.ts check`. 근거: `.claude/skills/flows/SKILL.md` "입구를 더함", `project-docs/flows/README.md`의 `declared_only`.
17. 아래 위험 test를 쓰고 바꾼 곳의 test를 돌린 뒤 `npm run check`.

## 끝남

- `npm run check`가 통과한다(sdk notes, flows, `packages/protocol`·`packages/core`·`packages/shell`·`packages/sdk/agent`의 tsc 포함). `node tools/check-sdk-notes.ts`가 아무것도 찍지 않는다.
- `node packages/shell/renderer/build.ts`가 된다(check가 renderer build를 보지 않는다).
- `packages/mobile`은 이 task가 고치지 않지만 protocol의 type을 import하므로 `cd packages/mobile && npm ci && npm run typecheck`가 통과한다.
- 위험 test:
  - `packages/protocol/lophn-agent/content-block_test.ts`(새 file, 표 하나): "글 밖으로 나가거나 거꾸로이거나 겹치거나 범위 글이 `name`과 다른 언급은 schema가 거절하고, 글 끝까지 닿는 범위와 UTF-16 surrogate 쌍 뒤의 범위는 받는다". 판정하는 함수가 우리 code이고 경계값이 있어서 쓴다(`write-test` "상한과 경계값").
  - `packages/core/lophn-agent/session/message-body_test.ts`(새 test 하나): "redaction이 글 길이를 바꾸면 어긋난 언급만 빠지고 글과 맞는 언급은 그대로 저장된다". 빠지면 사람 메시지가 `invalid_input`로 거절되거나 엉뚱한 자리에 칩이 저장된다.
  - `packages/core/main/daemon/wiring/acp-build_test.ts`(새 test 하나, 표): "ACP로 나가는 사람 글(lophn 대화의 `redactBlocks`, harness 대화의 `redactDeep`)에서 redaction으로 어긋난 언급만 빠지고 글은 남는다". 저장 앞과 다른 code라 따로 본다.
  - 새 test 없이 기존 표에 줄만 더한다: `message-content_test.ts`의 "저장된 본문을 읽어 되돌린 block은 보낸 block과 같고 같은 bytes로 다시 저장된다"의 block 목록에 `mentions`(선택 칸 다 든 것)가 든 text block, `packages/protocol/plugins/declaration_test.ts`의 "checkDeclaration refuses … contributions missing their backend or ui" 표에 backend 없는 `attachment_source` 줄.
- 남지 않음: `grep -rn '"1\.25\.0"\|agent/1\.25\.0' packages/core/apps/packages/template tests/support packages/sdk/agent`가 0줄이다(고른 판이 다르면 그 앞 판). `grep -n '"1\.0\.0"' packages/protocol/plugins/contract.lock.json`이 0줄이다.

## 보고

- 바꾼 file
- 통과한 check(`npm run check`, renderer build, mobile typecheck, `node tools/check-sdk-notes.ts`, `node tools/flows.ts check`)
- 등록할 것: `package-lock.json`(`npm install`로 `packages/sdk/agent`의 `version`). `ROUTES`·`REMOTE_ALLOWED_ROUTES`·`WIRINGS`에 이 task가 더할 것은 없다(handler를 다는 wave 2·3 task가 낸다). `RUNTIME_MACHINE_ROUTES`, `tools/check-reads.ts`의 `PUBLISHED_OUTSIDE_ROUTES`, 창의 `RENDERER_MEMORY_ROUTES`도 필요 없다(새 route는 모두 read이고 `reads`가 없다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 고른 판 번호(계약, `@lophn/agent`), 검사를 단 자리(text 갈래 또는 배열), 저장 앞 redaction이 `id`·`uri`도 거르는지. 이미 정한 것(planner): redaction 뒤 범위가 글과 맞지 않게 된 칩은 빠지고 글은 남는다(roadmap 규칙. 조각마다 따로 거르지 않는다)
- 넘길 줄: 컴파일하려고 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: `mentions/search`와 plugin route 둘은 정의만 있고 core가 답하지 않는다(wave 2·3), `harness.mention_items`를 주고받는 쪽이 없다(wave 3), `attachment_source`를 선언해도 창에 서지 않는다(wave 3)
