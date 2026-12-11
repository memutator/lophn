import { Buffer } from "node:buffer";
import { parse } from "yaml";
import {
  createProductRedactor,
  type TextRedactor,
} from "../../base/redaction/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import {
  validateInputDeclaration,
  WORKFLOW_DOC_MAX_BYTES,
  type WorkflowDeclaration,
  type WorkflowEntry,
  workflowDeclarationSchema,
} from "../../protocol/workflows/mod.ts";
import type { DefinitionFile } from "./ports.ts";

const ENTRY_TEXT_SOURCE = {
  concern: "workflows",
  revision: "1",
  scope: "entry-text",
};

const defaultRedactor = createProductRedactor();

function truncateUtf8Bytes(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.byteLength <= maxBytes) return text;
  const suffix = "\n…";
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  if (maxBytes <= suffixBytes) return "";
  let cut = maxBytes - suffixBytes;
  while (cut > 0 && ((bytes[cut] as number) & 0xc0) === 0x80) {
    cut -= 1;
  }
  return `${bytes.subarray(0, cut).toString("utf8")}${suffix}`;
}

// 목록에 싣는 workflow.md의 글이다(화면이 시작 폼 위에 보인다). coordinator가 받는 본문은 자르지 않은 file이다.
export function sanitizeWorkflowDoc(
  raw: string | null | undefined,
  redact: TextRedactor = defaultRedactor,
): string | undefined {
  if (raw === null || raw === undefined || raw.trim() === "") return undefined;
  const safe = redact(ENTRY_TEXT_SOURCE, "text/plain", raw);
  if (safe === null || safe.trim() === "") return undefined;
  return truncateUtf8Bytes(safe, WORKFLOW_DOC_MAX_BYTES);
}

type Problem = NonNullable<WorkflowEntry["problem"]>;

export type ParsedDeclaration =
  | { ok: true; declaration: WorkflowDeclaration; coordinator: string }
  | { ok: false; problem: Problem; coordinator?: string };

// workflow.yaml과 workflow.md를 읽어 시작할 수 있는 정의인지 본다. 목록과 시작(coordinator)이 같은 판정을 쓴다.
// core schema는 `2020-01-01`이나 `yes`를 날짜·불리언으로 바꾸지 않고 글로 남긴다. 틀린 칸은 첫 하나만 싣는다.
export function parseDeclaration(file: DefinitionFile): ParsedDeclaration {
  if (file.declaration === null) {
    return {
      ok: false,
      problem: {
        reason: "no_declaration",
        message: "workflow.yaml is missing",
      },
    };
  }
  let value: unknown;
  try {
    value = parse(file.declaration, { schema: "core" });
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).split("\n")[0];
    return {
      ok: false,
      problem: { reason: "invalid_yaml", message: message ?? "invalid YAML" },
    };
  }
  const shaped = workflowDeclarationSchema.safeParse(value);
  if (!shaped.success) {
    const issue = shaped.error.issues[0];
    const path = issue?.path.map(String).join(".") || "(root)";
    return {
      ok: false,
      problem: {
        reason:
          issue?.path[0] === "inputs"
            ? "invalid_inputs"
            : "invalid_declaration",
        message: `${path}: ${issue?.message ?? "invalid"}`,
      },
    };
  }
  if (shaped.data.inputs !== undefined) {
    const checked = validateInputDeclaration(shaped.data.inputs);
    if (!checked.ok) {
      return {
        ok: false,
        problem: {
          reason: "invalid_inputs",
          message: Object.entries(checked.errors)
            .map(([field, msg]) => `inputs.${field}: ${msg}`)
            .join("; "),
        },
      };
    }
  }
  if (shaped.data.coordinator === undefined) {
    return {
      ok: false,
      problem: {
        reason: "no_coordinator",
        message:
          "workflow.yaml has no coordinator. A workflow is a playbook (workflow.md) that a coordinator agent follows: add `coordinator: <agent handle>` (steps, participants and flow.ts are no longer run; see the skill write-workflow)",
      },
    };
  }
  if (file.doc === null || file.doc.trim() === "") {
    return {
      ok: false,
      coordinator: shaped.data.coordinator,
      problem: {
        reason: "no_playbook",
        message:
          "workflow.md is missing: it is the playbook the coordinator follows",
      },
    };
  }
  return {
    ok: true,
    declaration: shaped.data,
    coordinator: shaped.data.coordinator,
  };
}

export function entryOf(
  project: Id<"prj">,
  key: string,
  file: DefinitionFile,
): WorkflowEntry {
  const parsed = parseDeclaration(file);
  const doc = sanitizeWorkflowDoc(file.doc);
  const common = {
    ...(file.id === undefined ? {} : { id: file.id as Id<"wfl"> }),
    key,
    project,
    name: file.name,
    ...(file.folder === undefined ? {} : { folder: file.folder }),
    ...(doc === undefined ? {} : { doc }),
  };
  if (!parsed.ok) {
    return {
      ...common,
      coordinator: parsed.coordinator ?? null,
      startable: false,
      problem: parsed.problem,
    };
  }
  return {
    ...common,
    coordinator: parsed.coordinator,
    startable: true,
    problem: null,
    ...(parsed.declaration.agents === undefined
      ? {}
      : { agents: parsed.declaration.agents }),
    ...(parsed.declaration.inputs === undefined
      ? {}
      : { inputs: parsed.declaration.inputs }),
  };
}
