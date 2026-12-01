import { parse } from "yaml";
import { ok } from "../../base/mod.ts";
import type {
  FileReference,
  ObjectDeclarations,
  Query,
} from "../object-graph/declare.ts";
import { eraseDefinition } from "./definitions.ts";
import type { WorkflowDirectory } from "./ports.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 계정을 가리키는 값이 이 계정으로 풀리나. 계정 지정 값을 푸는 규칙과 같다(id, id 앞머리, 이름, 이메일. 대소문자 무시). 정의의 칸은 앞뒤 공백을
// 잘라 읽고(`credential`의 schema가 trim한다), 빈 값은 어느 계정도 가리키지 않는다(빈 글자는 모든 id의 앞머리다).
function refersTo(
  ref: string,
  account: { id: string; names: readonly (string | null)[] },
): boolean {
  const wanted = ref.trim();
  if (wanted === "") return false;
  const lower = wanted.toLowerCase();
  return (
    account.id.startsWith(wanted) ||
    account.names.some((name) => name?.trim().toLowerCase() === lower)
  );
}

// workflow의 id는 ledger 표(`workflow_definitions`)가 `(project, name)`에 묶어 두고, 그 id가 object id다. 내용은 정의 폴더
// (`<data>/projects/<prj>/workflows/<name>/`)에 있다. 정의 file 안의 값을 읽는 길은 core main이 꽂는 directory다(layers: 이 module은 file을 모른다).
// 폴더는 `workflows/delete` route가 그래프가 끝난 뒤 지운다: tx 안에서 지우면 뒤 참조의 실패로 tx가 되돌아가도 폴더만 사라진다.
// 이름을 바꾸는 일은 그래프를 지나지 않는다: 가리키는 쪽이 모두 id이고 id는 이름을 바꿔도 그대로다.
export type AccountNames = (
  q: Query,
  id: string,
) => { id: string; names: readonly (string | null)[] } | null;

export function workflowObjects(deps: {
  directory: (sql: Query) => WorkflowDirectory;
  // 계정 module이 내는 조회(core main이 꽂는다). 계정을 가리키는 값이 이 계정으로 풀리는지 보는 이름들을 준다.
  accounts: { provider: AccountNames; harness: AccountNames };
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
        lives: "ledger",
        lifecycle: ["delete", "rename"],
        viaObjectsRemove: true,
        label(q, id) {
          const directory = deps.directory(q);
          const at = directory.where(id);
          return at === null
            ? null
            : `${directory.projectName(at.project) ?? at.project}/${at.name}`;
        },
        // id 행만 지운다. 폴더는 route가 그래프 뒤에 지운다.
        erase(tx, id) {
          eraseDefinition(tx.sql, id);
          return ok(undefined);
        },
      },
    ],
    references: [
      {
        name: "workflows.workflow_instances.project.running",
        from: null,
        to: "project",
        by: "id",
        table: "workflow_instances",
        column: "project",
        on_delete: "block",
        on_archive: "keep",
        find: (q, target) =>
          q
            .all(
              "SELECT id, workflow FROM workflow_instances WHERE project = ? AND state = 'running'",
              [target],
            )
            .map((row) => ({
              id: String(row["id"]),
              label: String(row["workflow"]),
            })),
      },
      {
        name: "workflows.workflow_definitions.project",
        from: "workflow",
        to: "project",
        by: "id",
        table: "workflow_definitions",
        column: "project",
        on_delete: "cascade",
        on_archive: "keep",
        find: (q, target) =>
          q
            .all(
              "SELECT id, name FROM workflow_definitions WHERE project = ?",
              [target],
            )
            .map((row) => ({
              id: String(row["id"]),
              label: String(row["name"]),
            })),
      },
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
      accountRef(
        "credential",
        "steps",
        "provider_account",
        deps.accounts.provider,
      ),
      accountRef(
        "credential",
        "participants",
        "provider_account",
        deps.accounts.provider,
      ),
      accountRef(
        "harness_account",
        "steps",
        "harness_account",
        deps.accounts.harness,
      ),
      accountRef(
        "harness_account",
        "participants",
        "harness_account",
        deps.accounts.harness,
      ),
    ],
  };
}
