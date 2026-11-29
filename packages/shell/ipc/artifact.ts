// shell renderer와 main 사이 artifact 탭 경계.
// main·preload·renderer가 함께 부르므로 import는 zod뿐이다. main tsc는 protocol을 보지 않으므로
// slug·ID 규칙은 app-frame.ts처럼 protocol의 사본이다.
// view의 폐기는 app-frame.ts의 shell:view-close를 그대로 쓴다(main이 view_session의 주인으로
// 가른다). artifact 화면은 renderer의 <webview>라 bounds·숨기기를 쓰지 않는다.
import { z } from "zod";

const ULID = "[0-7][0-9a-hjkmnp-tv-z]{25}";
const projectId = z.string().regex(new RegExp(`^prj_${ULID}$`));
const appId = z.string().regex(new RegExp(`^app_${ULID}$`));
// 다른 컴퓨터의 id. 있으면 그 컴퓨터의 artifact를 읽기 전용으로 연다(artifact 꼴만).
const machineId = z.string().regex(new RegExp(`^mch_${ULID}$`));
const workflowInstanceId = z.string().regex(new RegExp(`^wfi_${ULID}$`));
// artifact 이름(폴더 이름). protocol slugSchema의 사본이다.
export const artifactNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
// workflow 이름(폴더 이름). protocol workflowNameSchema의 사본이다.
export const workflowNameSchema = artifactNameSchema;
// workflow 정의 id(`workflow.yaml`의 id). 이름은 바뀌므로 artifact 대상은 id로 가리키고 main이 폴더를 푼다.
export const workflowIdSchema = z.string().regex(new RegExp(`^wfl_${ULID}$`));
const noControl = (value: string) => !/\p{Cc}/u.test(value);
const viewSession = z.string().min(1).refine(noControl);

export const ARTIFACT_OPEN_CHANNEL = "shell:artifact-open";
export const ARTIFACT_RELOAD_CHANNEL = "shell:artifact-reload";
export const ARTIFACT_LIST_CHANNEL = "shell:artifact-list";
export const ARTIFACT_DELETE_CHANNEL = "shell:artifact-delete";
// main → renderer push.
export const ARTIFACT_STATE_CHANNEL = "shell:artifact-state";
export const ARTIFACT_EVENT_CHANNEL = "shell:artifact-event";

// artifact는 project나 앱의 artifacts 폴더 안 이름이고(그릇 칸 project·app 가운데 하나), file은 사람이 고른 절대 path의
// .html이다. workflow는 project의 workflow artifact다. view가 instance일 때만 instance가 있고 그때는 꼭 있다.
export const artifactSourceSchema = z.union([
  z
    .object({
      kind: z.literal("artifact"),
      project: projectId,
      name: artifactNameSchema,
      machine: machineId.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("artifact"),
      app: appId,
      name: artifactNameSchema,
      machine: machineId.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("file"),
      project: projectId,
      path: z.string().min(1).max(4096).refine(noControl),
    })
    .strict(),
  z
    .object({
      kind: z.literal("workflow"),
      project: projectId,
      workflow: workflowIdSchema,
      view: z.enum(["static", "instance"]),
      instance: workflowInstanceId.optional(),
    })
    .strict()
    .refine((s) => (s.view === "instance") === (s.instance !== undefined)),
]);

export const artifactOpenSchema = z
  .object({ source: artifactSourceSchema })
  .strict();
export const artifactReloadSchema = z
  .object({ view_session: viewSession })
  .strict();
export const artifactListSchema = z.union([
  z.object({ project: projectId, machine: machineId.optional() }).strict(),
  z.object({ app: appId, machine: machineId.optional() }).strict(),
]);
const cleanUpMode = z.enum(["none", "now", "later"]);
const sessionId = z.string().regex(new RegExp(`^ses_${ULID}$`));

export const artifactDeleteSchema = z.union([
  z
    .object({
      project: projectId,
      name: artifactNameSchema,
      clean_up: cleanUpMode.optional(),
    })
    .strict(),
  z
    .object({
      app: appId,
      name: artifactNameSchema,
      clean_up: cleanUpMode.optional(),
    })
    .strict(),
]);

export const artifactDeleteResultSchema = z
  .object({
    deleted: z.literal(true),
    follow_ups: z.array(z.unknown()),
    handoff_session: sessionId.nullable(),
  })
  .strict();

export const artifactViewStateSchema = z
  .object({
    view_session: viewSession,
    source: artifactSourceSchema,
    // 입구 file의 절대 path. Edit source가 연다.
    file: z.string(),
    // renderer가 <webview src>에 그대로 넣는 주소. 다시 열 때마다(mount) 새 주소다.
    src: z.string(),
    // page의 title. load 전에는 빈 글이다.
    title: z.string(),
    loading: z.boolean(),
    health: z.enum(["ok", "unresponsive", "crashed"]),
  })
  .strict();

// open-link: 사용자 입력 직후 page에서 누른 http/https link. renderer가 browser 탭으로 연다.
// removed: 그 폴더가 지워져 main이 view를 버렸다. renderer는 그 탭을 폴더 없음 안내로 바꾼다.
export const artifactEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("open-link"),
      view_session: viewSession,
      url: z.string(),
    })
    .strict(),
  z.object({ kind: z.literal("removed"), view_session: viewSession }).strict(),
]);

export const artifactListItemSchema = z
  .object({
    name: z.string(),
    title: z.string(),
    description: z.string(),
    modified: z.string(),
  })
  .strict();

export type ArtifactSource = z.infer<typeof artifactSourceSchema>;
export type ArtifactOpen = z.infer<typeof artifactOpenSchema>;
export type ArtifactReload = z.infer<typeof artifactReloadSchema>;
export type ArtifactList = z.infer<typeof artifactListSchema>;
export type ArtifactDelete = z.infer<typeof artifactDeleteSchema>;
export type ArtifactDeleteResult = z.infer<typeof artifactDeleteResultSchema>;
export type ArtifactViewState = z.infer<typeof artifactViewStateSchema>;
export type ArtifactEvent = z.infer<typeof artifactEventSchema>;
export type ArtifactListItem = z.infer<typeof artifactListItemSchema>;

type ArtifactErrorCode =
  | "invalid_input"
  | "forbidden"
  | "not_found"
  | "unavailable"
  | "internal";

/** main이 IPC로 돌려주는 모양(`BrowserReply`와 같다). */
export type ArtifactReply<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: ArtifactErrorCode; message: string } };

/**
 * shell preload의 artifact API(window.lophnArtifact). 거절은 code만 실은 Error다.
 * open의 not_found는 폴더나 입구 file이 없다는 뜻이고 renderer는 placeholder를 그린다.
 * 봉한 session을 못 세웠으면 unavailable이다.
 */
export interface LophnArtifactApi {
  open(input: ArtifactOpen): Promise<ArtifactViewState>;
  reload(input: ArtifactReload): Promise<null>;
  list(input: ArtifactList): Promise<{ artifacts: ArtifactListItem[] }>;
  /** project나 앱의 artifact 폴더를 core를 통해 지운다. 되돌릴 수 없다. 열린 탭의 view는 main이 버리고 removed event를 민다. */
  delete(input: ArtifactDelete): Promise<ArtifactDeleteResult>;
  subscribeState(listener: (state: ArtifactViewState) => void): () => void;
  subscribeEvent(listener: (event: ArtifactEvent) => void): () => void;
}
