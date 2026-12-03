import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import { err, ok, type Result } from "../../../base/mod.ts";
import {
  agentHandleKey,
  DEFAULT_HARNESS_CHOICE,
  isHarnessRuntime,
  isReservedHandle,
} from "../../../protocol/lophn-agent/mod.ts";
import type { DataStep } from "../../storage/migration/mod.ts";

// 옛 정의의 `harness_choices`를 독립 Coding Preset 파일(`<handle>-<key>`)로 분리하고 원본에서 `harness_choices`와
// `default_harness_choice`를 지운다. `default_harness_choice`가 `default`가 아니었으면 그 실행 설정을 원본의
// `runtime`·`harness_config`로 승격한다. 새 preset 파일을 먼저 쓴 뒤 원본을 고쳐 중간에 끊겨도 멱등하다.
export const AGENT_HARNESS_CHOICES_STEP_ID = "agents.harness-choices";

const FENCE = "---";
const YAML_OPTIONS = { schema: "core" } as const;
const STRINGIFY_OPTIONS = {
  schema: "core",
  lineWidth: 0,
  aliasDuplicateObjects: false,
} as const;

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function splitFrontmatter(
  text: string,
): { fields: Plain; bodyTail: string } | null {
  const lines = text.split("\n");
  const isFence = (line: string | undefined) =>
    line !== undefined && line.replace(/\r$/, "") === FENCE;
  if (!isFence(lines[0])) return null;
  const close = lines.findIndex((line, i) => i > 0 && isFence(line));
  if (close === -1) return null;
  let parsed: unknown;
  try {
    parsed = parse(lines.slice(1, close).join("\n"), YAML_OPTIONS);
  } catch {
    return null;
  }
  if (!isPlain(parsed)) return null;
  return {
    fields: parsed,
    bodyTail: lines.slice(close + 1).join("\n"),
  };
}

function normalizeConfig(raw: unknown): Plain | undefined {
  if (!isPlain(raw)) return undefined;
  const out: Plain = {};
  if (typeof raw.model === "string" && raw.model.trim() !== "") {
    out.model = raw.model;
  }
  if (isPlain(raw.options)) {
    const sorted: Plain = {};
    for (const key of Object.keys(raw.options).sort()) {
      const val = raw.options[key];
      if (typeof val === "string" && val.trim() !== "") sorted[key] = val;
    }
    if (Object.keys(sorted).length > 0) out.options = sorted;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export const agentHarnessChoicesStep: DataStep = {
  id: AGENT_HARNESS_CHOICES_STEP_ID,
  async run(root, deps): Promise<Result<void>> {
    try {
      const files = (await readdir(`${root}/agents`).catch(() => [])).sort();
      const taken = new Set<string>();
      for (const file of files) {
        if (!file.endsWith(".md")) continue;
        const text = await readFile(`${root}/agents/${file}`, "utf8");
        const split = splitFrontmatter(text);
        const handle = split?.fields.handle;
        if (typeof handle === "string" && handle.trim() !== "") {
          taken.add(agentHandleKey(handle));
        }
      }

      for (const file of files) {
        if (!/^agt_.+\.md$/.test(file)) continue;
        const path = `${root}/agents/${file}`;
        const original = await readFile(path, "utf8");
        const split = splitFrontmatter(original);
        if (split === null) continue;
        const { fields, bodyTail } = split;
        if (
          !Object.hasOwn(fields, "harness_choices") &&
          !Object.hasOwn(fields, "default_harness_choice")
        ) {
          continue;
        }

        const baseHandle =
          typeof fields.handle === "string" ? fields.handle.trim() : "";
        const baseName =
          typeof fields.name === "string" && fields.name.trim() !== ""
            ? fields.name.trim()
            : baseHandle;
        const rawChoices = fields.harness_choices;

        if (isPlain(rawChoices) && baseHandle !== "") {
          for (const [key, rawChoice] of Object.entries(rawChoices)) {
            const trimmedKey = key.trim();
            if (
              trimmedKey === "" ||
              trimmedKey === DEFAULT_HARNESS_CHOICE ||
              !isPlain(rawChoice) ||
              typeof rawChoice.harness !== "string" ||
              !isHarnessRuntime(rawChoice.harness)
            ) {
              continue;
            }
            const presetHandle = `${baseHandle}-${trimmedKey}`;
            const handleKey = agentHandleKey(presetHandle);
            if (isReservedHandle(presetHandle) || taken.has(handleKey)) {
              continue;
            }
            const presetFields: Plain = {
              handle: presetHandle,
              name: `${baseName} (${trimmedKey})`,
              ...(isPlain(fields.workspace)
                ? { workspace: fields.workspace }
                : {}),
              ...(isPlain(fields.avatar) && fields.avatar.kind === "character"
                ? { avatar: fields.avatar }
                : {}),
              runtime: rawChoice.harness,
              ...(typeof fields.description === "string" &&
              fields.description.trim() !== ""
                ? { description: fields.description }
                : {}),
            };
            const config = normalizeConfig(rawChoice.config);
            if (config !== undefined) presetFields.harness_config = config;
            if (
              typeof fields.harness_account === "string" &&
              fields.harness_account.trim() !== ""
            ) {
              presetFields.harness_account = fields.harness_account;
            }
            if (fields.open === "tab" || fields.open === "background") {
              presetFields.open = fields.open;
            }
            const newId = deps.ids.newId("agt");
            const presetPath = `${root}/agents/${newId}.md`;
            const presetText = `${FENCE}\n${stringify(presetFields, STRINGIFY_OPTIONS)}${FENCE}\n`;
            await writeFile(`${presetPath}.tmp`, presetText, "utf8");
            await rename(`${presetPath}.tmp`, presetPath);
            taken.add(handleKey);
          }
        }

        const nextFields: Plain = { ...fields };
        const defaultKey =
          typeof fields.default_harness_choice === "string"
            ? fields.default_harness_choice
            : DEFAULT_HARNESS_CHOICE;
        if (
          defaultKey !== DEFAULT_HARNESS_CHOICE &&
          isPlain(rawChoices) &&
          Object.hasOwn(rawChoices, defaultKey)
        ) {
          const promoted = rawChoices[defaultKey];
          if (
            isPlain(promoted) &&
            typeof promoted.harness === "string" &&
            isHarnessRuntime(promoted.harness)
          ) {
            nextFields.runtime = promoted.harness;
            const config = normalizeConfig(promoted.config);
            if (config !== undefined) nextFields.harness_config = config;
            else delete nextFields.harness_config;
          }
        }
        delete nextFields.harness_choices;
        delete nextFields.default_harness_choice;

        let updated: string;
        if (Object.keys(nextFields).length === 0) {
          updated = bodyTail.replace(/^(?:[ \t]*\r?\n)+/, "");
        } else {
          updated = `${FENCE}\n${stringify(nextFields, STRINGIFY_OPTIONS)}${FENCE}\n${bodyTail}`;
        }
        await writeFile(`${path}.tmp`, updated, "utf8");
        await rename(`${path}.tmp`, path);
      }
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "agent harness_choices could not be migrated",
      });
    }
  },
};
