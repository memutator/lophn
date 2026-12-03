// 다른 컴퓨터로 file을 보내고(offline이면 hub가 맡았다가 켜지면 나른다) 받은 file을 확인·정리하는 계약이다.
import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineMemory } from "../base/route.ts";
import { atSchema, sha256Schema } from "../base/values.ts";

export const TRANSFER_MAX_FILES = 64;
export const TRANSFER_MAX_FILE_BYTES = 64 * 1024 * 1024;
export const TRANSFER_NOTE_MAX_CHARS = 4000;
export const TRANSFER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const transferFileEntrySchema = z.strictObject({
  name: z.string().min(1).max(255),
  rel_path: z.string().min(1).max(512),
  size: z.number().int().min(0).max(TRANSFER_MAX_FILE_BYTES),
  sha256: sha256Schema,
  executable_stripped: z.boolean().optional(),
});
export type TransferFileEntry = z.infer<typeof transferFileEntrySchema>;

export const transferDeliveryStateSchema = z.enum([
  "queued",
  "held_at_hub",
  "delivered",
  "expired",
  "failed",
]);
export type TransferDeliveryState = z.infer<typeof transferDeliveryStateSchema>;

export const transferCustodianKindSchema = z.enum([
  "hub",
  "phone",
  "shared_folder",
]);
export type TransferCustodianKind = z.infer<typeof transferCustodianKindSchema>;

export const transferCustodianSchema = z.strictObject({
  kind: transferCustodianKindSchema,
  id: z.string().min(1).max(256),
  name: z.string().min(1).max(256),
  held: z.number().int().min(0),
  total: z.number().int().min(1),
});
export type TransferCustodian = z.infer<typeof transferCustodianSchema>;

export const transferRecordSchema = z.strictObject({
  id: idSchema("trf"),
  from_machine: idSchema("mch"),
  from_name: z.string().min(1).max(128),
  to_machine: idSchema("mch"),
  to_name: z.string().min(1).max(128),
  direction: z.enum(["outgoing", "incoming"]),
  note: z.string().nullable(),
  target_project: z.string().min(1).max(256).nullable().optional(),
  suggested_path: z.string().min(1).max(512).nullable().optional(),
  files: z.array(transferFileEntrySchema),
  state: transferDeliveryStateSchema,
  held_by: z.array(idSchema("mch")).optional(),
  // 보낸 쪽이 읽을 때 붙은 Hub에 물어 채운다(저장하지 않는다). Hub가 이 transfer의 carry file(조각과 meta) 가운데 든 수.
  // held === total이면 이 컴퓨터를 꺼도 Hub가 대상에게 넘긴다.
  at_hub: z
    .strictObject({
      held: z.number().int().min(0),
      total: z.number().int().min(1),
    })
    .optional(),
  // Hub 컴퓨터·연결된 폰·공유 폴더를 통합한 custodian 진행 상태. held === total인 custodian이 하나라도 있으면 이 컴퓨터를 꺼도 된다.
  at_custodian: transferCustodianSchema.optional(),
  custodians: z.array(transferCustodianSchema).optional(),
  inbox_dir: z.string().nullable(),
  created_at: atSchema,
  updated_at: atSchema,
  expires_at: atSchema,
});
export type TransferRecord = z.infer<typeof transferRecordSchema>;

export const transfersSend = defineMemory({
  resource: "transfers",
  method: "send",
  name: "transfers.send",
  input: z.strictObject({
    to: z.string().min(1).max(128),
    paths: z.array(z.string().min(1)).min(1).max(TRANSFER_MAX_FILES),
    note: z.string().max(TRANSFER_NOTE_MAX_CHARS).optional(),
    target_project: z.string().min(1).max(256).optional(),
    suggested_path: z.string().min(1).max(512).optional(),
    allow_outside_workspace: z.boolean().optional(),
  }),
  output: z.strictObject({
    transfer: idSchema("trf"),
    to_machine: idSchema("mch"),
    to_name: z.string(),
    state: transferDeliveryStateSchema,
    held_by: z.array(idSchema("mch")).optional(),
    at_custodian: transferCustodianSchema.optional(),
    custodians: z.array(transferCustodianSchema).optional(),
    target_project: z.string().min(1).max(256).nullable().optional(),
    suggested_path: z.string().min(1).max(512).nullable().optional(),
    files: z.array(transferFileEntrySchema),
    created_at: atSchema,
    expires_at: atSchema,
  }),
  actors: ["user", "agent"],
  errors: [
    "invalid_input",
    "not_found",
    "forbidden",
    "conflict",
    "unavailable",
  ],
});

export const transfersList = defineMemory({
  resource: "transfers",
  method: "list",
  name: "transfers.list",
  input: z.strictObject({
    direction: z.enum(["incoming", "outgoing", "all"]).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  }),
  output: z.strictObject({
    transfers: z.array(transferRecordSchema),
  }),
  actors: ["user", "agent"],
  errors: ["invalid_input", "forbidden", "unavailable"],
});

export const transfersStatus = defineMemory({
  resource: "transfers",
  method: "status",
  name: "transfers.status",
  input: z.strictObject({
    transfer: idSchema("trf"),
  }),
  output: z.strictObject({
    transfer: transferRecordSchema,
  }),
  actors: ["user", "agent"],
  errors: ["invalid_input", "not_found", "forbidden", "unavailable"],
});

export const transfersClear = defineMemory({
  resource: "transfers",
  method: "clear",
  name: "transfers.clear",
  input: z.strictObject({
    transfer: idSchema("trf"),
    delete_inbox_files: z.boolean().optional(),
  }),
  output: z.strictObject({
    cleared: z.boolean(),
  }),
  actors: ["user"],
  errors: ["invalid_input", "not_found", "forbidden", "unavailable"],
});

export const transfersPlace = defineMemory({
  resource: "transfers",
  method: "place",
  name: "transfers.place",
  input: z.strictObject({
    transfer: idSchema("trf"),
    project: z.string().min(1).max(256).optional(),
    destination_dir: z.string().min(1).max(2048).optional(),
    subdir: z.string().max(512).optional(),
    files: z
      .array(z.string().min(1).max(512))
      .max(TRANSFER_MAX_FILES)
      .optional(),
    overwrite: z.boolean().optional(),
    move: z.boolean().optional(),
  }),
  output: z.strictObject({
    transfer: idSchema("trf"),
    destination_dir: z.string(),
    placed: z.array(
      z.strictObject({
        rel_path: z.string(),
        path: z.string(),
        size: z.number().int().min(0),
      }),
    ),
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "not_found",
    "forbidden",
    "conflict",
    "unavailable",
  ],
});

export const TRANSFER_ROUTES = [
  transfersSend,
  transfersList,
  transfersStatus,
  transfersClear,
  transfersPlace,
] as const;
