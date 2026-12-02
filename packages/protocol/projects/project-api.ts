// project 등록·수정·보관·조회 계약.
import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import {
  iconReadOutputSchema,
  iconSetOutputSchema,
  iconSetSchema,
} from "../base/icon.ts";
import { defineCommand, defineRead } from "../base/route.ts";
import { archiveStateSchema } from "../base/values.ts";
import {
  projectFolderReadSchema,
  projectFoldersSchema,
} from "./project-folders.ts";
import {
  absolutePathSchema,
  PROJECT_FORMER_IDENTITIES_MAX,
  projectIdentitySchema,
  projectIdSchema,
  revisionSchema,
  slugSchema,
} from "./values.ts";

// slug name은 call의 `workspace: {project: 이름}`이 맞춰 쓰는 key이고 title은 사람에게 보이는 이름이다.
export const projectRecordSchema = z.object({
  id: projectIdSchema,
  name: slugSchema,
  title: z.string().min(1),
  purpose: z.string(),
  revision: revisionSchema,
  status: archiveStateSchema,
  folders: z.array(projectFolderReadSchema),
  // 기계를 넘는 id. 등록할 때 ledger에서 난다(clone은 다른 기계의 id를 들고 온다).
  identity: projectIdentitySchema,
  // 이 project가 전에 가졌던 identity(잇기, 나누기). 오래된 것이 앞이고 지금 identity는 들지 않는다. 앱이 옛
  // identity로 key한 줄을 옮길 때 쓴다.
  former_identities: z
    .array(projectIdentitySchema)
    .max(PROJECT_FORMER_IDENTITIES_MAX),
  // 사람이 [Separate project]로 나눴다. 어느 컴퓨터에서도 같은 저장소와 자동으로 맞춰지지 않는다.
  separated: z.boolean(),
  // 폴더의 git 여부(null이면 아직 폴더를 읽지 못했다)와 대표 remote.
  repo: z.enum(["git", "none"]).nullable(),
  remote: z.object({ key: z.string(), url: z.string() }).nullable(),
});
export type ProjectRecord = z.infer<typeof projectRecordSchema>;

const projectRegisterInputSchema = z.strictObject({
  id: projectIdSchema,
  name: slugSchema,
  title: z.string().min(1),
  purpose: z.string(),
  folders: projectFoldersSchema,
  // 다른 기계의 project를 clone할 때 그 id. clone 자격(machine:projects-clone)만 쓴다.
  identity: projectIdentitySchema.optional(),
});
const editFields = {
  name: slugSchema.optional(),
  title: z.string().min(1).optional(),
  purpose: z.string().optional(),
  folders: projectFoldersSchema.optional(),
};
const projectEditInputSchema = z
  .strictObject({
    project: projectIdSchema,
    ...editFields,
  })
  .refine(
    (value) =>
      Object.keys(editFields).some(
        (field) => value[field as keyof typeof editFields] !== undefined,
      ),
    { message: "edit must change at least one field" },
  );
const projectRefInputSchema = z.strictObject({
  project: projectIdSchema,
});
// 찾을 수 없게 된 등록 폴더를 사람이 새 위치로 이어 준다.
const projectRelinkFolderInputSchema = z.strictObject({
  project: projectIdSchema,
  folder_path: absolutePathSchema,
  new_path: absolutePathSchema,
});
const projectBaseRevisionSchema = z.strictObject({
  base_revision: revisionSchema,
});

const writeErrors = [
  "invalid_input",
  "not_found",
  "conflict",
  "forbidden",
] as const;
const readErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "unavailable",
] as const;
const readers = ["user", "agent", "app"] as const;

export const projectApi = {
  // machine은 clone한 저장소를 등록하는 core 안 자격(machine:projects-clone)만 받는다.
  register: defineCommand({
    resource: "projects",
    method: "create",
    name: "project.create",
    changes: [{ name: "projects", id: (_input, output) => output.id }],
    // project.add·project.clone은 core 안에서 이 command를 불러서 따로 달지 않는다.
    emits: [
      {
        event: "project.created",
        payload: (_input, output) => ({
          project: output.id,
          workspace: { kind: "project", id: output.id },
        }),
      },
    ],
    input: projectRegisterInputSchema,
    output: projectRecordSchema,
    compare: z.strictObject({}),
    actors: ["user", "machine"],
    errors: ["invalid_input", "conflict", "forbidden"],
  }),
  edit: defineCommand({
    resource: "projects",
    method: "update",
    name: "project.update",
    changes: [{ name: "projects", id: (_input, output) => output.id }],
    input: projectEditInputSchema,
    output: projectRecordSchema,
    compare: projectBaseRevisionSchema,
    actors: ["user"],
    errors: writeErrors,
  }),
  relinkFolder: defineCommand({
    resource: "projects",
    method: "relink_folder",
    name: "project.relink_folder",
    changes: [{ name: "projects", id: (_input, output) => output.id }],
    input: projectRelinkFolderInputSchema,
    output: projectRecordSchema,
    compare: projectBaseRevisionSchema,
    actors: ["user"],
    errors: writeErrors,
  }),
  archive: defineCommand({
    resource: "projects",
    method: "archive",
    name: "project.archive",
    changes: [{ name: "projects", id: (_input, output) => output.id }],
    emits: [
      {
        event: "project.archived",
        payload: (_input, output) => ({
          project: output.id,
          workspace: { kind: "project", id: output.id },
        }),
      },
    ],
    input: projectRefInputSchema,
    output: projectRecordSchema,
    compare: projectBaseRevisionSchema,
    actors: ["user"],
    errors: ["not_found", "conflict", "forbidden"],
  }),
  unarchive: defineCommand({
    resource: "projects",
    method: "unarchive",
    name: "project.unarchive",
    changes: [{ name: "projects", id: (_input, output) => output.id }],
    input: projectRefInputSchema,
    output: projectRecordSchema,
    compare: projectBaseRevisionSchema,
    actors: ["user"],
    errors: ["not_found", "conflict", "forbidden"],
  }),
  delete: defineCommand({
    resource: "projects",
    method: "delete",
    name: "project.delete",
    changes: [{ name: "projects", id: (input) => input.project }],
    input: projectRefInputSchema,
    output: projectRefInputSchema,
    compare: projectBaseRevisionSchema,
    actors: ["user"],
    errors: [
      "invalid_input",
      "not_found",
      "conflict",
      "forbidden",
      "unavailable",
    ],
  }),
  // 사람이 올린 icon을 정하거나(icon) 지운다(null). revision을 올리지 않는다.
  setIcon: defineCommand({
    resource: "projects",
    method: "set_icon",
    name: "project.set_icon",
    changes: [{ name: "projects", id: (input) => input.project }],
    input: z.strictObject({ project: projectIdSchema, icon: iconSetSchema }),
    output: iconSetOutputSchema,
    actors: ["user"],
    errors: ["invalid_input", "not_found"],
  }),
  // 올린 icon이 없으면 icon이 null이다(오류가 아니다. project는 첫 글자 표식으로 보인다).
  icon: defineRead({
    resource: "projects",
    method: "icon",
    name: "project.icon",
    input: projectRefInputSchema,
    // ledger read는 as_of_seq를 붙여 read 공통 모양으로 검사한다(app.icon은 API read라 감싸지 않는다).
    output: withReadCommon(iconReadOutputSchema),
    reads: [{ name: "projects", id: (input) => input.project }],
    actors: ["user"],
    errors: ["invalid_input", "unauthorized", "forbidden", "not_found"],
  }),
  list: defineRead({
    resource: "projects",
    method: "list",
    name: "project.list",
    input: z.strictObject({
      status: archiveStateSchema.optional(),
      // 그 기계를 넘는 id를 가진 project만. 한 기계에 많아야 하나다.
      identity: projectIdentitySchema.optional(),
      cursor: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    }),
    output: withReadCommon(
      z.object({ projects: z.array(projectRecordSchema) }),
    ),
    reads: ["projects"],
    actors: readers,
    errors: [
      "invalid_input",
      "unauthorized",
      "forbidden",
      "conflict",
      "unavailable",
    ],
  }),
  get: defineRead({
    resource: "projects",
    method: "get",
    name: "project.get",
    input: projectRefInputSchema,
    output: withReadCommon(z.object({ project: projectRecordSchema })),
    reads: [{ name: "projects", id: (input) => input.project }],
    // runtime이 memory 항목 글 안의 project id의 지금 이름을 machine 자격으로 읽는다.
    actors: [...readers, "machine"],
    errors: [
      "invalid_input",
      "unauthorized",
      "forbidden",
      "not_found",
      "unavailable",
    ],
  }),
  resolve: defineRead({
    resource: "projects",
    method: "resolve",
    name: "project.resolve",
    input: z.strictObject({ path: absolutePathSchema }),
    output: withReadCommon(
      z.object({
        project: projectRecordSchema,
        folder_path: absolutePathSchema,
      }),
    ),
    reads: ["projects"],
    // 읽기만 한다. 폴더 경로로 프로젝트를 찾는 것이고 agent는 project.list·get으로 같은 자료를 이미 읽는다. `lophn command`가 이걸 부른다.
    actors: ["user", "agent"],
    errors: readErrors,
  }),
} as const;

export const PROJECT_API_ROUTES = [
  projectApi.register,
  projectApi.edit,
  projectApi.relinkFolder,
  projectApi.archive,
  projectApi.unarchive,
  projectApi.delete,
  projectApi.setIcon,
  projectApi.icon,
  projectApi.list,
  projectApi.get,
  projectApi.resolve,
] as const;
