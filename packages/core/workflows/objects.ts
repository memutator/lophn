import { parse } from "yaml";
import type {
  FileReference,
  ObjectDeclarations,
  Query,
} from "../object-graph/declare.ts";
import type { WorkflowDirectory } from "./ports.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 계정을 가리키는 값이 이 계정으로 풀리나. 계정 지정 값을 푸는 규칙과 같다(id, id 앞머리, 이름, 이메일. 대소문자 무시).
function refersTo(
  ref: string,
  account: { id: string; names: readonly (string | null)[] },
): boolean {
  const lower = ref.toLowerCase();
  return (
    ref === account.id ||
    account.id.startsWith(ref) ||
    account.names.some((name) => name?.toLowerCase() === lower)
  );
}

function providerAccount(q: Query, id: string) {
  const row = q.get(
    "select id, label, account from provider_credentials where id = ?",
    [id],
  );
  if (row === undefined) return null;
  let email: string | null = null;
  try {
    const account =
      row["account"] === null
        ? null
        : (JSON.parse(String(row["account"])) as { email?: unknown });
    email = typeof account?.email === "string" ? account.email : null;
  } catch {
    email = null;
  }
  return {
    id,
    names: [row["label"] === null ? null : String(row["label"]), email],
  };
}

function harnessAccount(q: Query, id: string) {
  const row = q.get(
    "select id, label, email from harness_accounts where id = ?",
    [id],
  );
  return row === undefined
    ? null
    : {
        id,
        names: [
          row["label"] === null ? null : String(row["label"]),
          String(row["email"]),
        ],
      };
}

// workflow는 정의 file(`<data>/projects/<prj>/workflows/<name>/workflow.yaml`)에 살고 그 file의 `id`가 object id다. 정의를 읽는 길은
// core main이 꽂는 directory다(layers: 이 module은 file을 모른다). 폴더는 `workflows/delete` route가 그래프가 끝난 뒤 지운다:
// tx 안에서 지우면 뒤 참조의 실패로 tx가 되돌아가도 폴더만 사라진다. 이름을 바꾸는 일은 그래프를 지나지 않는다: 가리키는 쪽이 모두 id다.
export function workflowObjects(deps: {
  directory: (sql: Query) => WorkflowDirectory;
}): ObjectDeclarations {
  // 정의가 계정을 이름으로 적은 칸이다(steps와 participants 아래 `credential`·`harness_account`). program은 file을 고치지 않고 agent에게 넘긴다.
  const accountRef = (
    field: "credential" | "harness_account",
    where: "steps" | "participants",
    to: "provider_account" | "harness_account",
    accountOf: (
      q: Query,
      id: string,
    ) => { id: string; names: readonly (string | null)[] } | null,
  ): FileReference => ({
    name: `workflows.workflow.${where}.${field}`,
    from: "workflow",
    to,
    by: "name",
    place: `<data>/projects/<prj>/workflows/<name>/workflow.yaml의 ${where}.*.${field}`,
    on_delete: "hand_off",
    on_rename: "hand_off",
    on_archive: "keep",
    find(q, target) {
      const account = accountOf(q, target);
      if (account === null) return [];
      const directory = deps.directory(q);
      return directory.definitions().flatMap((definition) => {
        let value: unknown;
        try {
          value = parse(definition.declaration, { schema: "core" });
        } catch {
          return [];
        }
        const group = isRecord(value) ? value[where] : undefined;
        const refs = isRecord(group)
          ? Object.values(group).flatMap((item) =>
              isRecord(item) && typeof item[field] === "string"
                ? [item[field]]
                : [],
            )
          : [];
        return refs.some((ref) => refersTo(ref, account))
          ? [
              {
                id: definition.id,
                label: `${directory.projectName(definition.project) ?? definition.project}/${definition.name}`,
              },
            ]
          : [];
      });
    },
  });

  return {
    kinds: [
      {
        kind: "workflow",
        lives: "file",
        lifecycle: ["delete", "rename"],
        label(q, id) {
          const directory = deps.directory(q);
          const at = directory.where(id);
          return at === null
            ? null
            : `${directory.projectName(at.project) ?? at.project}/${at.name}`;
        },
      },
    ],
    references: [
      // instance는 정의를 지워도 남는다(지난 일의 기록). 이름은 시작한 때의 것이다.
      {
        name: "workflows.workflow_instances.workflow_id",
        from: null,
        to: "workflow",
        by: "id",
        table: "workflow_instances",
        column: "workflow_id",
        on_delete: "keep",
        on_archive: "keep",
        find: (q, target) =>
          q
            .all(
              "select id from workflow_instances where workflow_id = ? order by id",
              [target],
            )
            .map((row) => ({
              id: String(row["id"]),
              label: String(row["id"]),
            })),
      },
    ],
    files: [
      accountRef("credential", "steps", "provider_account", providerAccount),
      accountRef(
        "credential",
        "participants",
        "provider_account",
        providerAccount,
      ),
      accountRef("harness_account", "steps", "harness_account", harnessAccount),
      accountRef(
        "harness_account",
        "participants",
        "harness_account",
        harnessAccount,
      ),
    ],
  };
}
