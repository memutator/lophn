import { createHash } from "node:crypto";
import { sep } from "node:path";
import {
  checkDeclaration,
  contractCompatible,
  type Issue,
  PLUGIN_CONTRACT_VERSION,
  type PluginDeclaration,
  pluginDeclarationSchema,
  pluginIdSchema,
} from "../../protocol/plugins/mod.ts";
import type { PluginFs } from "./fs.ts";

// `<data root>/plugins/<id>/`의 발견과 hash다. plugin.json은 읽지만 code는 돌리지 않는다.
// hash는 믿음의 근거다(`plugins.trust`): 폴더 안 file의 상대 경로와 내용 hash를 경로 순으로 이어 sha256을 낸다.
// 마디 하나라도 점으로 시작하는 path(.git, .DS_Store)는 뺀다. symlink가 폴더 밖(realpath 기준)을 가리키면 그 plugin은 읽지 않는다:
// 믿은 뒤 폴더 밖 file을 바꿔 승인받지 않은 code를 싣는 길을 막는다.

export const PLUGINS_FOLDER = "plugins";

export type HashResult =
  | { sha256: string; issues: [] }
  | { sha256: null; issues: Issue[] };

export async function hashPluginFolder(
  dir: string,
  fs: PluginFs,
): Promise<HashResult> {
  const issues: Issue[] = [];
  const files: { rel: string; abs: string }[] = [];
  const root = await fs.realpath(dir);
  const inside = (real: string) => real === root || real.startsWith(root + sep);

  async function walk(abs: string, rel: string): Promise<void> {
    const entries = await fs.list(abs);
    if (entries === null) {
      issues.push({ path: rel, message: "folder disappeared" });
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const childAbs = `${abs}/${entry.name}`;
      if (entry.kind === "dir") {
        await walk(childAbs, childRel);
      } else if (entry.kind === "file") {
        files.push({ rel: childRel, abs: childAbs });
      } else if (entry.kind === "symlink") {
        let real: string;
        try {
          real = await fs.realpath(childAbs);
        } catch {
          issues.push({ path: childRel, message: "symlink target is missing" });
          continue;
        }
        if (!inside(real)) {
          issues.push({
            path: childRel,
            message: "symlink points outside the plugin folder",
          });
          continue;
        }
        const kind = await fs.kindOf(real);
        if (kind === "file") files.push({ rel: childRel, abs: real });
        else if (kind === "dir") {
          issues.push({ path: childRel, message: "symlink to a folder" });
        }
      }
    }
  }
  await walk(dir, "");
  if (issues.length > 0) return { sha256: null, issues };

  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const whole = createHash("sha256");
  try {
    for (const file of files) {
      const content = createHash("sha256")
        .update(await fs.readFile(file.abs))
        .digest("hex");
      whole.update(`${file.rel}\0${content}\n`);
    }
  } catch {
    return {
      sha256: null,
      issues: [{ path: "", message: "a plugin file could not be read" }],
    };
  }
  return { sha256: whole.digest("hex"), issues: [] };
}

export type Discovered = {
  id: string;
  dir: string;
  // 검사를 지난 선언이다. 아니면 null이고 `problem`이 있다.
  declaration: PluginDeclaration | null;
  // 선언이 적은 계약 판(읽을 수 있을 때).
  contract: string | null;
  sha256: string | null;
  issues: Issue[];
  problem: "declaration_invalid" | "contract_version" | null;
};

function invalid(
  base: Pick<Discovered, "id" | "dir">,
  issues: Issue[],
  extra: Partial<Discovered> = {},
): Discovered {
  return {
    ...base,
    declaration: null,
    contract: null,
    sha256: null,
    issues,
    problem: "declaration_invalid",
    ...extra,
  };
}

export async function discoverPlugin(
  dataRoot: string,
  id: string,
  fs: PluginFs,
): Promise<Discovered | null> {
  return readPluginFolder(`${dataRoot}/${PLUGINS_FOLDER}/${id}`, id, fs);
}

export async function readPluginFolder(
  dir: string,
  id: string,
  fs: PluginFs,
): Promise<Discovered | null> {
  if ((await fs.kindOf(dir)) !== "dir") return null;
  const base = { id, dir };
  const hashed = await hashPluginFolder(dir, fs);
  if (hashed.sha256 === null) return invalid(base, hashed.issues);
  const sha256 = hashed.sha256;

  const text = await fs.readText(`${dir}/plugin.json`);
  if (text === null) {
    return invalid(
      base,
      [{ path: "plugin.json", message: "plugin.json is missing" }],
      { sha256 },
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return invalid(
      base,
      [{ path: "plugin.json", message: "plugin.json is not valid JSON" }],
      { sha256 },
    );
  }
  const declared = (raw as { contract?: unknown } | null)?.contract;
  const contract = typeof declared === "string" ? declared : null;
  if (
    contract !== null &&
    !contractCompatible(contract, PLUGIN_CONTRACT_VERSION)
  ) {
    return invalid(
      base,
      [
        {
          path: "contract",
          message: `contract ${contract} does not fit this lophn (contract ${PLUGIN_CONTRACT_VERSION})`,
        },
      ],
      { sha256, contract, problem: "contract_version" },
    );
  }
  const issues = checkDeclaration(raw);
  const parsed = pluginDeclarationSchema.safeParse(raw);
  if (parsed.success && parsed.data.id !== id) {
    issues.push({
      path: "id",
      message: `id must be the folder name ${id}`,
    });
  }
  if (!parsed.success || issues.length > 0) {
    return invalid(base, issues, { sha256, contract });
  }
  return {
    ...base,
    declaration: parsed.data,
    contract,
    sha256,
    issues: [],
    problem: null,
  };
}

export async function discoverPlugins(
  dataRoot: string,
  fs: PluginFs,
  reserved?: { has(id: string): boolean },
): Promise<Discovered[]> {
  const entries = await fs.list(`${dataRoot}/${PLUGINS_FOLDER}`);
  if (entries === null) return [];
  const found: Discovered[] = [];
  for (const entry of entries) {
    if (
      entry.kind !== "dir" ||
      reserved?.has(entry.name) ||
      !pluginIdSchema.safeParse(entry.name).success
    ) {
      continue;
    }
    const one = await discoverPlugin(dataRoot, entry.name, fs);
    if (one !== null) found.push(one);
  }
  return found.sort((a, b) => (a.id < b.id ? -1 : 1));
}
