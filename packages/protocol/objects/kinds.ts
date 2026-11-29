import { z } from "zod";

// 참조와 수명을 다루는 object 종류의 닫힌 목록. 신호 schema와 owned table이 kind를 검사하므로 새 kind는 이 목록을 고친다.
export const OBJECT_KINDS = [
  "app",
  "release",
  "project",
  "session",
  "agent",
  "skill",
  "job",
  "workflow",
  "artifact",
  "annotation",
  "memory_entry",
  "provider_account",
  "harness_account",
] as const;
export const objectKindSchema = z.enum(OBJECT_KINDS);
export type ObjectKind = z.infer<typeof objectKindSchema>;

// id 꼴이 kind마다 달라(workflow는 id가 없고 이름이 key) object는 kind와 id 글자 한 쌍으로 가리킨다.
export const objectRefSchema = z.strictObject({
  kind: objectKindSchema,
  id: z.string().min(1),
});
export type ObjectRef = z.infer<typeof objectRefSchema>;

// 참조가 가리키는 대상이 지워질 때의 정책. 참조마다 하나를 선언으로 고르고, 정책 목록은 닫혀 있다.
//   cascade: 같이 지운다(대상 없이는 뜻이 없는 것).
//   block: 지움을 막는다(`conflict`, `details.reason: "blocked"`, `details.by`: 막은 참조 이름들).
//   detach: 칸을 비운다(행은 남고 가리킴만 뗀다).
//   keep: 남기고, 읽는 쪽이 "대상 없음"으로 본다(기록은 남긴다).
//   hand_off: program이 고치지 못하는 것이라 agent에게 follow-up으로 넘긴다. 실행은 cascade(follow-up)가 한다.
export const DELETE_POLICIES = [
  "cascade",
  "block",
  "detach",
  "keep",
  "hand_off",
] as const;
export type DeletePolicy = (typeof DELETE_POLICIES)[number];

// 대상이 보관될 때. pause: 쉰다(되살리면 이어진다). keep: 그대로 둔다.
export const ARCHIVE_POLICIES = ["pause", "keep"] as const;
export type ArchivePolicy = (typeof ARCHIVE_POLICIES)[number];

// 대상의 이름이 바뀔 때. follow: 이름으로 가리키는 곳을 같이 고친다. hand_off: agent에게 넘긴다.
export const RENAME_POLICIES = ["follow", "hand_off"] as const;
export type RenamePolicy = (typeof RENAME_POLICIES)[number];

// 남지 않는 event `ObjectRemoved`의 payload. subject는 object id이고 kind는 여기 둔다(kind마다 id 꼴이 다르다).
// `SessionEnded`는 session이 더 돌지 않게 된 runtime event라 따로 두고, 이 신호는 지움에만 낸다.
export const objectRemovedPayloadSchema = z.strictObject({
  kind: objectKindSchema,
});
export type ObjectRemovedPayload = z.infer<typeof objectRemovedPayloadSchema>;
