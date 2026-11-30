import { resolve, sep } from "node:path";
import { err, ok, type Result } from "../../base/mod.ts";
import { pluginIdSchema } from "../../protocol/plugins/mod.ts";
import { hashPluginFolder } from "./folder.ts";
import type { PluginFs } from "./fs.ts";

// 승인한 hash의 plugin 폴더 사본이다(`<data root>/plugin-copies/<id>/<sha256>/`). 사람이 믿은 것은 hash이므로 backend 자식과 core가 띄우는
// 명령은 이 사본에서 돈다: 사본의 hash를 다시 재어 승인한 hash와 같을 때만 쓰므로 견준 내용과 도는 내용이 같은 bytes다(믿은 뒤 폴더가 바뀌어도
// 승인하지 않은 code가 돌지 않는다). 사본은 다시 만들 수 있는 것이라 data step이 없다.
// 복사는 hash와 같은 규칙이다: 점으로 시작하는 마디는 빼고 symlink는 가리키는 file의 내용을 일반 file로 쓴다(hash가 내용을 본다).

export const PLUGIN_COPIES_FOLDER = "plugin-copies";
const TMP_PREFIX = ".tmp-";

const copiesOf = (dataRoot: string, plugin: string) =>
  `${dataRoot}/${PLUGIN_COPIES_FOLDER}/${plugin}`;

async function copyFolder(
  fs: PluginFs,
  from: string,
  to: string,
): Promise<void> {
  await fs.mkdir(to);
  for (const entry of (await fs.list(from)) ?? []) {
    if (entry.name.startsWith(".")) continue;
    const source = `${from}/${entry.name}`;
    const target = `${to}/${entry.name}`;
    if (entry.kind === "dir") {
      await copyFolder(fs, source, target);
    } else if (entry.kind === "file") {
      await fs.writeFile(target, await fs.readFile(source));
    } else if (entry.kind === "symlink") {
      const real = await fs.realpath(source);
      if ((await fs.kindOf(real)) === "file") {
        await fs.writeFile(target, await fs.readFile(real));
      }
    }
  }
}

export async function approvedCopy(input: {
  dataRoot: string;
  plugin: string;
  // 그 plugin의 폴더다.
  dir: string;
  // 사람이 승인한 hash다.
  sha256: string;
  fs: PluginFs;
}): Promise<Result<{ dir: string }>> {
  const { fs, sha256 } = input;
  const base = copiesOf(input.dataRoot, input.plugin);
  const target = `${base}/${sha256}`;
  const tmp = `${base}/${TMP_PREFIX}${input.plugin}`;
  try {
    // 있는 사본도 쓸 때마다 다시 잰다. 누가 사본을 고쳤으면 지우고 새로 만든다.
    if ((await fs.kindOf(target)) === "dir") {
      if ((await hashPluginFolder(target, fs)).sha256 === sha256) {
        return ok({ dir: target });
      }
      await fs.remove(target);
    }
    await fs.remove(tmp);
    await copyFolder(fs, input.dir, tmp);
    if ((await hashPluginFolder(tmp, fs)).sha256 !== sha256) {
      await fs.remove(tmp);
      return err({
        code: "conflict",
        message: "plugin files changed while copying",
      });
    }
    await fs.rename(tmp, target);
    return ok({ dir: target });
  } catch (thrown) {
    await fs.remove(tmp).catch(() => undefined);
    return err({
      code: "unavailable",
      message: `plugin files could not be copied: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    });
  }
}

// `keep`의 사본만 남긴다. null이면 그 plugin의 사본을 모두 지운다. 지우는 것은 `plugin-copies/<id>/` 안뿐이다.
export async function pruneCopies(input: {
  dataRoot: string;
  plugin: string;
  keep: string | null;
  fs: PluginFs;
}): Promise<void> {
  const { fs, keep } = input;
  if (!pluginIdSchema.safeParse(input.plugin).success) return;
  const base = copiesOf(input.dataRoot, input.plugin);
  const root = resolve(base);
  const inside = (path: string) => resolve(path).startsWith(root + sep);
  if (keep === null) {
    await fs.remove(base);
    return;
  }
  for (const entry of (await fs.list(base)) ?? []) {
    if (entry.name === keep || entry.name.startsWith(TMP_PREFIX)) continue;
    const path = `${base}/${entry.name}`;
    if (inside(path)) await fs.remove(path);
  }
}

// 사본 폴더를 돌려주는 port다. plugin마다 한 줄로 이어 돌려 복사끼리 겹치지 않는다. 복사하는 사이 바뀌었으면 그 plugin을 다시 읽는다
// (`changed`가 된다).
export type PluginCopyPort = (
  plugin: string,
  source: { dir: string; sha256: string },
) => Promise<Result<string>>;

export function createCopyPort(deps: {
  dataRoot: string;
  fs: PluginFs;
  rescan(plugin: string): Promise<void>;
}): PluginCopyPort {
  const chains = new Map<string, Promise<unknown>>();
  return (plugin, source) => {
    const run = async (): Promise<Result<string>> => {
      const copied = await approvedCopy({
        dataRoot: deps.dataRoot,
        plugin,
        dir: source.dir,
        sha256: source.sha256,
        fs: deps.fs,
      });
      if (copied.ok) return ok(copied.value.dir);
      if (copied.error.code === "conflict") {
        void deps.rescan(plugin).catch(() => undefined);
      }
      return copied;
    };
    const next = (chains.get(plugin) ?? Promise.resolve()).then(run, run);
    chains.set(
      plugin,
      next.catch(() => undefined),
    );
    return next;
  };
}
