import { z } from "zod";

// ID 접두사 목록은 여기만 갖는다.
const ID_PREFIXES = {
  prj: "Project",
  doc: "Document",
  ver: "Version",
  app: "App",
  rel: "Release",
  grt: "Grant",
  inv: "Invocation",
  pkg: "Package",
  rpt: "Report",
  apr: "TurnRequest",
  qgr: "QuestionGroup",
  qst: "Question",
  rvt: "Revert",
  pst: "Preset",
  asg: "Assignment",
  ses: "Session",
  msg: "Message",
  mcl: "ModelCall",
  tcl: "ToolCall",
  pvd: "Provider",
  crd: "ProviderCredential",
  hac: "HarnessAccount",
  agt: "Agent",
  trn: "Turn",
  cal: "Call",
  act: "ActivationAttempt",
  rwd: "Rewind",
  ann: "Annotation",
  anb: "AnnotationBatch",
  att: "Attachment",
  run: "Run",
  wfi: "WorkflowInstance",
  wfl: "Workflow",
  job: "Job",
  jbr: "JobRun",
  ntc: "Notice",
  pub: "Publication",
  sdr: "SdkReview",
  sdf: "SdkFeature",
  fup: "FollowUp",
  tab: "Tab",
  hrq: "HostRequest",
  dev: "Device",
  mch: "Machine",
  pri: "ProjectIdentity",
  rcl: "RemoteCall",
  bpf: "BrowserProfile",
  mal: "Mail",
  pcr: "ProjectCommandRun",
  trf: "Transfer",
  pcs: "PhoneCustody",
  stg: "StagedSettings",
  wkt: "Worktree",
  wai: "Wait",
  mem: "MemoryEntry",
} as const;

export type IdPrefix = keyof typeof ID_PREFIXES;

// 소문자 Crockford base32. 첫 글자는 시각 48bit의 상위 bit라 0~7만 된다.
const ULID = "[0-7][0-9a-hjkmnp-tv-z]{25}";

export function idSchema<P extends IdPrefix>(prefix: P) {
  return z.string().regex(new RegExp(`^${prefix}_${ULID}$`));
}

// port와 값 type이 쓰는 id 모양이다. 값 검사는 `idSchema(prefix)`가 한다.
export type Id<P extends IdPrefix> = `${P}_${string}`;

function isIdPrefix(prefix: string): prefix is IdPrefix {
  return Object.hasOwn(ID_PREFIXES, prefix);
}

// 접두사 표의 어느 id든 받는다.
export const anyIdSchema = z.string().refine(
  (value) => {
    const prefix = value.slice(0, value.indexOf("_"));
    return isIdPrefix(prefix) && idSchema(prefix).safeParse(value).success;
  },
  { message: "invalid id" },
);

export const turnIdSchema = idSchema("trn");
