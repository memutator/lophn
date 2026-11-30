// 설치 묶음을 만든다. 서명은 하지 않는다.
//
//   node tools/package/main.ts [--target linux|mac|win] [--dir] [--out <dir>]
//
// `--target`이 없으면 지금 OS. `--dir`은 설치 묶음(.deb·dmg·nsis) 없이 풀린 앱까지만 만든다(CI가 쓴다).
// 산출물은 <out>(기본 저장소의 build/<target>)에 둔다. 이 도구는 build만 한다. Linux 설치·기동·sandbox 확인은
// tools/verify-linux-install.ts가 Ubuntu에서 하며, 그 전에는 Linux 배포를 사용 가능으로 표시하지 않는다.
//
// 세 OS 모두 같은 순서다: shell·renderer build → electron-builder `dir`(풀린 앱) → 그 안에 platform/, desktop/,
// skills/를 넣는다 → target별로 묶는다(linux.ts, mac.ts, win.ts).
//   platform/    packages source, npm production node_modules/(core가 load하는 node-pty 포함), dist/*.mjs(`PLATFORM_ENTRIES`의
//                자식 process 진입점. plugin backend host와 plugin ui 묶음도 이 표에 있어 새 진입점은 표에만 더한다)
//   desktop/     빌드된 desktop 화면
//   skills/      coding agent skill 배포 원본
import { type SpawnOptions, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { checklistFor, installedVersion } from "../install-checklist.ts";
import { bundlePlatform } from "./bundle-platform.ts";
import * as linux from "./linux.ts";
import * as mac from "./mac.ts";
import { markSpawnHelpers } from "./spawn-helper.ts";
import * as win from "./win.ts";

const TARGETS = { linux, mac, win };
type TargetName = keyof typeof TARGETS;

export type Context = {
  repo: string;
  shellMain: string;
  out: string;
  version: string;
  run: typeof run;
  write: typeof write;
  builder(args: string[]): Promise<void>;
};

const repo = fileURLToPath(new URL("../..", import.meta.url)).replace(
  /[\\/]$/,
  "",
);
const shellMain = join(repo, "packages", "shell", "main");

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): Promise<void> {
  console.log(`$ ${command} ${args.join(" ")}`);
  const spawnOptions: SpawnOptions = {
    cwd: options.cwd,
    env: options.env ? { ...process.env, ...options.env } : undefined,
    stdio: ["ignore", "inherit", "inherit"],
    // Windows의 npm은 .cmd라 shell이 필요하다.
    shell: process.platform === "win32" && command === "npm",
  };
  const child = spawn(command, args, spawnOptions);
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on("close", resolve);
    child.on("error", reject);
  });
  if (code !== 0) throw new Error(`${command} failed (${code})`);
}

async function write(path: string, text: string, mode: number): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
  await chmod(path, mode);
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

// 설치본이 띄우는 package는 core와 cli이고(cli가 coding-agent를 선언해 같이 온다), member는 그 package.json들이 선언한 @lophn 의존을 따라 정한다.
// 손으로 적은 목록은 선언과 어긋나 설치본에서 import가 풀리지 않았다.
const PLATFORM_ROOTS = ["packages/core", "packages/cli"];

async function platformMembers(): Promise<string[]> {
  const lock = JSON.parse(
    await readFile(join(repo, "package-lock.json"), "utf8"),
  );
  const packages: Record<
    string,
    { name?: string; dependencies?: Record<string, string> }
  > = lock.packages;
  const byName = new Map<string, string>();
  for (const [path, entry] of Object.entries(packages)) {
    if (path !== "" && !path.startsWith("node_modules/") && entry.name) {
      byName.set(entry.name, path);
    }
  }
  const members = new Set<string>();
  const queue = [...PLATFORM_ROOTS];
  while (queue.length > 0) {
    const path = queue.shift()!;
    if (members.has(path)) continue;
    members.add(path);
    for (const name of Object.keys(packages[path]?.dependencies ?? {})) {
      const member = byName.get(name);
      if (member) queue.push(member);
    }
  }
  return [...members].sort();
}

// Windows에서 npm은 workspace member와 file: override를 절대 경로 junction으로 잇는다(`--install-links`는 workspace에 듣지 않는다).
// 설치본을 build 폴더 밖으로 옮기면 끊기므로:
// - `@lophn/*`는 `.ts`를 node_modules 안에 복사하면 Node 24가 type stripping을 거부하므로(`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`),
//   node_modules 바깥의 `platform/packages/*`를 상대 경로로 re-export하는 `.mjs` stub 패키지로 바꾼다.
// - `@anthropic-ai/*` 등은 그대로 복사본으로 바꾼다.
async function stubPackageExports(
  value: unknown,
  linkDir: string,
  targetDir: string,
): Promise<unknown> {
  if (typeof value === "string") {
    if (!value.endsWith(".ts")) return value;
    const stubRel = value.replace(/\.ts$/, ".mjs");
    const stubAbs = join(linkDir, stubRel);
    const targetAbs = join(targetDir, value);
    const relImport = relative(dirname(stubAbs), targetAbs).replaceAll(
      "\\",
      "/",
    );
    await mkdir(dirname(stubAbs), { recursive: true });
    await writeFile(stubAbs, `export * from "${relImport}";\n`);
    return stubRel;
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = await stubPackageExports(v, linkDir, targetDir);
    }
    return out;
  }
  return value;
}

async function copyLinkedMembers(modules: string) {
  for (const scopeName of ["@lophn", "@anthropic-ai"]) {
    const scope = join(modules, scopeName);
    if (!(await exists(scope))) continue;
    for (const name of await readdir(scope)) {
      const link = join(scope, name);
      if (!(await lstat(link)).isSymbolicLink()) continue;
      const target = await realpath(link);
      await rm(link, { recursive: true });
      if (scopeName === "@lophn") {
        const pkg = JSON.parse(
          await readFile(join(target, "package.json"), "utf8"),
        );
        await mkdir(link, { recursive: true });
        if (pkg.exports !== undefined) {
          pkg.exports = await stubPackageExports(pkg.exports, link, target);
        }
        await writeFile(
          join(link, "package.json"),
          JSON.stringify(pkg, null, 2) + "\n",
        );
      } else {
        await cp(target, link, { recursive: true });
      }
    }
  }
}

// core와 CLI는 Node로 뜨므로 platform/ 안에서 풀리는 npm production 의존이 있어야 한다. core의 PTY host가 쓰는 node-pty도 여기서 푼다.
async function stagePlatform(bundle: string, copyMembers: boolean) {
  const platform = join(bundle, "platform");
  await cp(join(repo, "packages"), join(platform, "packages"), {
    recursive: true,
    // shell은 Electron이 따로 싣는다. mobile은 폰 앱(root workspace 밖)이라 설치본에 필요 없다. node_modules는 아래 npm ci가 새로 푼다.
    // test·testdata·fixtures는 실행에 쓰지 않는다.
    filter: (source) => {
      const rel = relative(join(repo, "packages"), source).split(sep);
      const base = rel.at(-1) ?? "";
      return (
        rel[0] !== "shell" &&
        rel[0] !== "mobile" &&
        !rel.includes("node_modules") &&
        !rel.includes("testdata") &&
        !rel.includes("fixtures") &&
        !base.endsWith("_test.ts")
      );
    },
  });
  const root = JSON.parse(await readFile(join(repo, "package.json"), "utf8"));
  // build 도구 의존은 설치본에서 쓰지 않는다. member 의존만 남긴다.
  delete root.dependencies;
  delete root.devDependencies;
  root.workspaces = await platformMembers();
  await writeFile(
    join(platform, "package.json"),
    JSON.stringify(root, null, 2) + "\n",
  );
  await copyFile(
    join(repo, "package-lock.json"),
    join(platform, "package-lock.json"),
  );
  await cp(
    join(repo, "tools", "empty-package"),
    join(platform, "tools", "empty-package"),
    { recursive: true },
  );
  // 의존 install script는 설치본에 필요 없고 build 기계에서 돌릴 이유도 없다.
  await run(
    "npm",
    ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: platform },
  );
  if (copyMembers) {
    await copyLinkedMembers(join(platform, "node_modules"));
    await rm(join(platform, "tools"), { recursive: true, force: true });
  }
  await bundlePlatform(repo, platform);
  await markSpawnHelpers(join(platform, "node_modules"));
  // core가 띄우는 PTY host가 node-pty를 load한다. node-pty 1.1.0은 macOS·Windows의 N-API prebuild를 싣고 Linux만 없어(위
  // `--ignore-scripts`라 build도 없다) Linux에서만 core가 도는 Electron에 맞춰 source로 compile한다.
  // 최신 Linux build 기계의 glibc(2.42+ cfset*speed)에 묶이지 않도록 호환 헤더로 baseline symbol version을 고정한다.
  if (process.platform === "linux") {
    const shell = JSON.parse(
      await readFile(join(shellMain, "package.json"), "utf8"),
    );
    const compatHeader = join(repo, "tools", "package", "linux-glibc-compat.h");
    const cxxflags = [process.env.CXXFLAGS, "-include", compatHeader]
      .filter((part): part is string => Boolean(part))
      .join(" ");
    await run(
      process.execPath,
      [
        join(repo, "node_modules", "@electron", "rebuild", "lib", "cli.js"),
        "-f",
        "-v",
        shell.devDependencies.electron,
        "-m",
        join(platform, "node_modules", "node-pty"),
      ],
      { env: { CXXFLAGS: cxxflags } },
    );
  }
}

async function stageContent(bundle: string) {
  const dist = join(repo, "packages", "shell", "renderer", "dist");
  await cp(dist, join(bundle, "desktop"), { recursive: true });
  // skill 배포 원본(coding-agent/guides). 원본이 아직 없으면 빈 폴더를 둔다.
  const skills = join(bundle, "skills");
  await mkdir(skills, { recursive: true });
  const source = join(repo, "packages", "coding-agent", "guides", "skills");
  if (await exists(source)) await cp(source, skills, { recursive: true });
}

// electron-builder에 줄 앱 폴더. shell main의 의존은 모두 esbuild가 번들(dist/)에 넣어 runtime에 풀 package가 없다(node-pty는
// core의 것이라 platform/에 있다). workspace 안의 shell main을 그대로 주면 root `overrides`의 빈 package symlink를 builder가 보고
// 멈추므로, 저장소 밖 폴더에 package.json과 번들만 둔다.
async function stageApp(app: string) {
  const pkg = JSON.parse(
    await readFile(join(shellMain, "package.json"), "utf8"),
  );
  await mkdir(app, { recursive: true });
  await writeFile(
    join(app, "package.json"),
    JSON.stringify(
      {
        ...pkg,
        scripts: undefined,
        dependencies: {},
        devDependencies: { electron: pkg.devDependencies.electron },
      },
      null,
      2,
    ) + "\n",
  );
  for (const name of ["dist", "packaging", "electron-builder.yml"]) {
    await cp(join(shellMain, name), join(app, name), { recursive: true });
  }
  await run(
    "npm",
    [
      "install",
      "--omit=dev",
      "--ignore-scripts",
      "--package-lock=false",
      "--no-audit",
      "--no-fund",
    ],
    { cwd: app },
  );
}

async function main(): Promise<void> {
  const hostTarget: Record<string, string> = {
    linux: "linux",
    darwin: "mac",
    win32: "win",
  };
  const name = option("--target") ?? hostTarget[process.platform];
  if (name === undefined || !(name in TARGETS)) {
    throw new Error(`unknown target ${name} (linux|mac|win)`);
  }
  const target = TARGETS[name as TargetName];
  const dirOnly = process.argv.includes("--dir");
  // electron-builder는 cwd가 app/이라 상대 경로를 거기서 푼다. 이 script와 builder가 다른 폴더를 보면
  // 설치 묶음 없는 installer가 나오므로 여기서 절대 경로로 굳힌다.
  const out = resolve(option("--out") ?? join(repo, "build", name));
  // 제품 판은 root package.json 하나다. Electron 앱에는 build 때 넣는다.
  const version: string = JSON.parse(
    await readFile(join(repo, "package.json"), "utf8"),
  ).version;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  const app = join(out, "app");
  const builderOut = join(out, "builder");
  const builder = (args: string[]) =>
    run(
      process.execPath,
      [
        join(repo, "node_modules", "electron-builder", "cli.js"),
        ...args,
        `-c.directories.output=${builderOut}`,
        `-c.extraMetadata.version=${version}`,
        // 서명·notarize는 하지 않는다.
        "-c.mac.identity=null",
        ...target.BUILDER_ARGS,
      ],
      { cwd: app, env: { CSC_IDENTITY_AUTO_DISCOVERY: "false" } },
    );

  await run(process.execPath, ["build.ts"], { cwd: shellMain });
  await run(process.execPath, ["build.ts"], {
    cwd: join(repo, "packages", "shell", "renderer"),
  });
  await stageApp(app);
  await builder(target.BUILDER_DIR);

  const unpacked = target.unpacked(builderOut);
  const bundle = target.bundle(unpacked);
  await stagePlatform(bundle, target.COPY_MEMBERS);
  await stageContent(bundle);
  const ctx = { repo, shellMain, out, version, run, write, builder };
  await target.stage(ctx, bundle);
  if (dirOnly) {
    console.log(`built ${unpacked}`);
  } else {
    await target.pack(ctx, unpacked);
  }
  writeInstallChecklist(out, version);
}

// build가 끝난 뒤의 덤이라 실패해도 build를 실패시키지 않는다. 깔린 판은 지금 OS 기준이다.
function writeInstallChecklist(out: string, version: string) {
  try {
    const file = join(out, "install-checklist.md");
    writeFileSync(file, checklistFor(installedVersion(), version));
    console.log(`install checklist ${file}`);
  } catch (error) {
    console.warn(`install checklist skipped: ${error}`);
  }
}

await main();
