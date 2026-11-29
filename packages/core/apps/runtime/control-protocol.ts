// core ↔ supervisor 제어 protocol의 op와 입출력(apps 안쪽). platform 감독 pipe의
// worker_request·worker_response envelope 위에서 오가므로 envelope는 platform이 정하고,
// 여기는 op 이름과 payload 모양만 정한다. core는 앱 코드를 import하지 않고 supervisor와
// 이 모양으로만 말한다.
import { z } from "zod";
import {
  appToolTargetSchema,
  processApplyResponseSchema,
  processCallRequestSchema,
  processCallResponseSchema,
  processSnapshotMergeResponseSchema,
  processSnapshotRequestSchema,
  processSnapshotResponseSchema,
  processSyncApplyResponseSchema,
  processSyncCleanupRequestSchema,
  processSyncCleanupResponseSchema,
  processSyncReapplyResponseSchema,
} from "../../../protocol/apps/calls/mod.ts";
import { errorBodySchema } from "../../../protocol/base/mod.ts";

export const SUPERVISOR_OPS = {
  // 원하는 앱 상태를 알린다. 접수만 답하고 시작은 비동기다(관측으로 따라간다).
  reconcile: "apps.reconcile",
  // 앱 하나의 현재 프로세스 관측.
  observe: "apps.observe",
  // 그 nonce의 프로세스를 새 nonce로 다시 띄운다.
  restart: "apps.restart",
  // 그 앱의 broker 연결을 새 요청부터 막는다. 이미 한 전송은 취소하지 않는다.
  block: "apps.block",
  // 지운 앱의 supervisor 표(log handle, memory 관측)를 비운다.
  forget: "apps.forget",
  // 앱 log file에 줄 하나를 쓴다. 쓰는 쪽은 supervisor 하나다.
  appendLog: "apps.append_log",
  // core가 앱 process에 보내는 호출 하나와 뒤집은 changeset 적용. supervisor는 그 process의
  // control socket으로 중계만 한다.
  call: "apps.call",
  apply: "apps.apply",
  // sync 앱(`runs_on`에 phone이 있거나 `sync`가 table을 보냄)의 DB: 폰이나 다른 기계에서 온 변경 묶음 적용, 폰이나 폴더가 받을
  // snapshot 뜨기, 다른 기계의 snapshot 합치기, 흔적 정리, held 변경 다시 적용. 중계만 한다.
  syncApply: "apps.sync_apply",
  snapshot: "apps.snapshot",
  snapshotMerge: "apps.snapshot_merge",
  syncCleanup: "apps.sync_cleanup",
  syncReapply: "apps.sync_reapply",
  // preview 프로세스(운영 자식과 따로 한 앱에 많아야 하나)의 시작·관측·종료. 운영 상태와
  // 활성 참조를 건드리지 않는다(apps/preview).
  previewStart: "apps.preview_start",
  previewObserve: "apps.preview_observe",
  previewStop: "apps.preview_stop",
  // release 준비 요청의 접수·조회·취소. 진행은 supervisor 메모리다(apps/releases).
  releasePrepare: "releases.prepare",
  releasePreparation: "releases.preparation",
  releaseCancel: "releases.cancel_preparation",
  // activation(apps/releases): 앱을 붙들고 자식 종료를 확인, 후보를 준비 모드로 시작, commit 뒤 열기,
  // 붙들기 해제. 데이터 작업(backup·migrate·restore)은 앱 전용 data worker를 supervisor가 띄운다.
  activationPause: "apps.activation_pause",
  activationPrepare: "apps.activation_prepare",
  activationOpen: "apps.activation_open",
  activationResume: "apps.activation_resume",
  dataJob: "apps.data_job",
} as const;

const appId = z.string().regex(/^app_[0-7][0-9a-hjkmnp-tv-z]{25}$/);
const releaseId = z.string().regex(/^rel_[0-7][0-9a-hjkmnp-tv-z]{25}$/);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const desiredAppSchema = z.strictObject({
  app: z.string().min(1),
  release: z.string().min(1),
  bundleHash: sha256,
  runEnabled: z.boolean(),
  archived: z.boolean(),
  tools: z.array(z.string().min(1)),
  subscribed: z.array(z.string().min(1)).optional(),
  dataSchema: z.number().int().nonnegative(),
  entry: z.string().min(1),
  dataPath: z.string().min(1),
});
export const reconcileOutputSchema = z.strictObject({
  accepted: z.literal(true),
});

export const observeInputSchema = z.strictObject({ app: appId });
const reasonSchema = z.strictObject({
  code: z.string().min(1),
  summary: z.string().min(1),
});
// supervisor가 지금 쥔 프로세스 하나. 자식이 없으면(멈춤·crash loop) nonce·endpoint가 빈 값이다.
const observationWireSchema = z.strictObject({
  app: appId,
  release: releaseId.nullable(),
  mode: z.enum(["live", "preview"]),
  bundle_hash: sha256.nullable(),
  process_nonce: z.string(),
  endpoint: z.string(),
  tools: z.array(z.string()),
  ready: z.boolean(),
  accepting: z.boolean(),
  reason: reasonSchema.optional(),
  record_failed: z.string().optional(),
});
export type ObservationWire = z.infer<typeof observationWireSchema>;
export const observeOutputSchema = z.strictObject({
  observation: observationWireSchema.nullable(),
});

export const restartInputSchema = z.strictObject({
  app: appId,
  process_nonce: z.string().min(1),
});
export const restartOutputSchema = z.strictObject({ restarted: z.boolean() });

export const blockInputSchema = z.strictObject({ app: appId });
export const blockOutputSchema = z.strictObject({
  blocked: z.number().int().min(0),
});

export const appendLogInputSchema = z.strictObject({
  app: appId,
  invocation: z.null(),
  text: z.string().min(1),
});
export const appendLogOutputSchema = z.strictObject({ written: z.boolean() });

// preview 프로세스 하나의 시작 입력이다. core가 nonce와 disposable 영역(dataPath)을 먼저 만들고
// 운영 DesiredApp과 같은 모양으로 알린다. release는 준비 전 bundle이면 null이다.
const previewNonceSchema = z.string().regex(/^[0-9A-Za-z-]{8,64}$/);
export const previewLaunchSchema = z.strictObject({
  app: appId,
  nonce: previewNonceSchema,
  release: releaseId.nullable(),
  bundleHash: sha256,
  tools: z.array(z.string().min(1)),
  subscribed: z.array(z.string().min(1)).optional(),
  dataSchema: z.number().int().nonnegative(),
  entry: z.string().min(1),
  dataPath: z.string().min(1),
});
export type PreviewLaunch = z.infer<typeof previewLaunchSchema>;
export const previewStartOutputSchema = z.strictObject({
  accepted: z.literal(true),
});
export const previewObserveInputSchema = z.strictObject({
  app: appId,
  process_nonce: previewNonceSchema,
});
export const previewStopInputSchema = previewObserveInputSchema;
export const previewStopOutputSchema = z.strictObject({
  stopped: z.boolean(),
});

// release 준비. 접수는 즉시 답하고 진행은 `releasePreparation`으로 따라간다.
const requestKey = z.string().min(1).max(128);
export const releasePrepareInputSchema = z.strictObject({
  app: appId,
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  request_key: requestKey,
  // 연결된 source 경계. core가 앱 등록에서 읽는다.
  source_path: z.string().min(1),
  // 그 앱의 active release의 data schema. 없으면 null이다.
  previous_schema: z.number().int().nonnegative().nullable(),
});
export const releasePreparationInputSchema = z.strictObject({
  app: appId,
  request_key: requestKey,
});
export const releasePreparationOutputSchema = z.strictObject({
  app: appId,
  request_key: requestKey,
  status: z.enum(["preparing", "completed", "cancelled", "failed", "unknown"]),
  bundle_hash: sha256.nullable(),
  declaration_hash: sha256.nullable(),
  failure: z
    .strictObject({
      stage: z.enum(["build", "dependencies", "migration"]),
      reason: z.string(),
    })
    .nullable(),
});
export type ReleasePreparationWire = z.infer<
  typeof releasePreparationOutputSchema
>;
export const activationAppInputSchema = z.strictObject({ app: appId });
export const activationPauseOutputSchema = z.strictObject({
  confirmed: z.boolean(),
});
export const activationPrepareOutputSchema = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    process_nonce: z.string().min(1),
    attestation: z.strictObject({
      release: releaseId,
      bundle_hash: sha256,
      tools: z.array(z.string()),
      data_schema: z.number().int().nonnegative(),
    }),
  }),
  z.strictObject({ ok: z.literal(false), reason: z.string() }),
]);
export const activationOpenOutputSchema = z.strictObject({
  opened: z.boolean(),
});
export const activationResumeOutputSchema = z.strictObject({
  accepted: z.literal(true),
});

// 앱 전용 data worker 작업 한 번이다. 입력은 `DataJobInput` 한 줄이고 출력은 `DataJobOutput` 한 줄이다.
export const dataJobInputSchema = z.strictObject({ line: z.string().min(1) });
export const dataJobOutputSchema = z.strictObject({
  ok: z.boolean(),
  line: z.string().nullable(),
});

export const releaseCancelOutputSchema = z.strictObject({
  accepted: z.literal(true),
});

// 호출 중계. 출력이 control frame 하나에 안 들면 worker_response는 `{stream}`만 싣고 출력 JSON은 같은 channel의
// bytes frame과 end로 온다(`StreamedPayload`). 앱에 보내지 못했으면 `sent: false`, 보낸 뒤 연결이 끊기거나 시간이 넘으면 `response: null`이다.
export const callInputSchema = z.strictObject({
  target: appToolTargetSchema,
  request: processCallRequestSchema,
});
export const callOutputSchema = z.discriminatedUnion("sent", [
  z.strictObject({
    sent: z.literal(false),
    error: errorBodySchema.shape.error,
  }),
  z.strictObject({
    sent: z.literal(true),
    response: processCallResponseSchema.nullable(),
  }),
]);
// 본문(ProcessApplyRequest)은 같은 request의 bytes stream이다. control frame 한도를 넘을 수 있다.
export const applyInputSchema = z.strictObject({
  app: appId,
});
export const applyOutputSchema = processApplyResponseSchema;
// 본문(ProcessSyncApplyRequest)은 apply처럼 같은 request의 bytes stream이다. changeset이 control frame을 넘을 수 있다.
// 출력(effective 묶음)도 frame을 넘으면 bytes stream으로 온다.
export const syncApplyInputSchema = z.strictObject({ app: appId });
export const syncApplyOutputSchema = processSyncApplyResponseSchema;
// 본문(ProcessSnapshotMergeRequest. keep 목록이 길 수 있다)은 같은 request의 bytes stream이고, 출력(effective와 held
// row)도 frame을 넘으면 bytes stream으로 온다.
export const snapshotMergeInputSchema = z.strictObject({ app: appId });
export const snapshotMergeOutputSchema = processSnapshotMergeResponseSchema;
export const syncCleanupInputSchema = z.strictObject({
  app: appId,
  ...processSyncCleanupRequestSchema.shape,
});
export const syncCleanupOutputSchema = processSyncCleanupResponseSchema;
// 본문(ProcessSyncReapplyRequest)은 같은 request의 bytes stream이다.
export const syncReapplyInputSchema = z.strictObject({ app: appId });
export const syncReapplyOutputSchema = processSyncReapplyResponseSchema;
export const snapshotInputSchema = z.strictObject({
  app: appId,
  ...processSnapshotRequestSchema.shape,
});
export const snapshotOutputSchema = processSnapshotResponseSchema;
