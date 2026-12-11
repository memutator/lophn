// plugin ui 입구를 ESM 하나로 묶는 자식 process다(esbuild를 daemon에 싣지 않는다). 사용: node ui-build.ts <plugin 폴더> <ui 입구>
// stdout에 JSON 한 줄 `{js, css}`를 낸다. 실패는 stderr에 한 줄이고 exit 1이다.
// `react`와 `react/jsx-runtime`은 묶지 않고 창이 준 것(`globalThis.__lophnPluginHost`)을 쓴다: plugin이 React를 따로 묶으면 hook이 shell tree에서 돌지 않는다.
// plugin 폴더 밖(realpath 기준)의 file은 묶지 않는다.
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import * as esbuild from "esbuild";
import { PLUGIN_UI_HOST_GLOBAL } from "../../protocol/plugins/mod.ts";
import { stagingGuard } from "../apps/releases/ui-build/staging-guard.ts";

const REACT_NAMES = [
  "Children",
  "Component",
  "Fragment",
  "Profiler",
  "PureComponent",
  "StrictMode",
  "Suspense",
  "cloneElement",
  "createContext",
  "createElement",
  "createRef",
  "forwardRef",
  "isValidElement",
  "lazy",
  "memo",
  "startTransition",
  "use",
  "useActionState",
  "useCallback",
  "useContext",
  "useDebugValue",
  "useDeferredValue",
  "useEffect",
  "useId",
  "useImperativeHandle",
  "useInsertionEffect",
  "useLayoutEffect",
  "useMemo",
  "useOptimistic",
  "useReducer",
  "useRef",
  "useState",
  "useSyncExternalStore",
  "useTransition",
  "version",
];
const JSX_NAMES = ["Fragment", "jsx", "jsxs", "jsxDEV"];

function shim(
  key: "react" | "jsxRuntime" | "pluginUi",
  names: string[],
): string {
  const host = `globalThis.${PLUGIN_UI_HOST_GLOBAL}.${key}`;
  return [
    `const host = ${host};`,
    "export default host;",
    ...names.map((name) => `export const ${name} = host.${name};`),
  ].join("\n");
}

const hostReact: esbuild.Plugin = {
  name: "plugin-host-react",
  setup(build) {
    build.onResolve({ filter: /^react(\/jsx-(dev-)?runtime)?$/ }, (args) => ({
      path: args.path,
      namespace: "lophn-host",
    }));
    build.onResolve({ filter: /^@lophn\/agent\/plugin-ui$/ }, (args) => ({
      path: args.path,
      namespace: "lophn-host",
    }));
    build.onLoad({ filter: /.*/, namespace: "lophn-host" }, (args) => ({
      contents:
        args.path === "react"
          ? shim("react", REACT_NAMES)
          : args.path === "@lophn/agent/plugin-ui"
            ? shim("pluginUi", ["useSlotSessionMetadata"])
            : shim("jsxRuntime", JSX_NAMES),
      loader: "js",
    }));
  },
};

const [folder, entry] = process.argv.slice(2);
if (folder === undefined || entry === undefined) {
  throw new Error("build arguments are missing");
}
const base = await realpath(folder);
try {
  const built = await esbuild.build({
    absWorkingDir: base,
    entryPoints: { ui: join(base, entry) },
    outdir: join(base, ".lophn-out"),
    write: false,
    bundle: true,
    format: "esm",
    jsx: "automatic",
    minify: true,
    loader: {
      ".module.css": "local-css",
      ".svg": "text",
      ".png": "dataurl",
      ".jpg": "dataurl",
      ".gif": "dataurl",
      ".webp": "dataurl",
      ".woff2": "dataurl",
      ".woff": "dataurl",
    },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
    plugins: [hostReact, stagingGuard(base)],
  });
  const text = (suffix: string) =>
    built.outputFiles.find((file) => file.path.endsWith(suffix))?.text ?? null;
  process.stdout.write(
    `${JSON.stringify({ js: text("ui.js"), css: text("ui.css") })}\n`,
  );
} catch (thrown) {
  const errors = (thrown as { errors?: esbuild.Message[] }).errors;
  const lines = errors?.map(
    (e) =>
      `${e.location ? `${e.location.file}:${e.location.line}:${e.location.column}: ` : ""}${e.text}`,
  ) ?? [thrown instanceof Error ? thrown.message : String(thrown)];
  process.stderr.write(`${lines.slice(0, 5).join("\n")}\n`);
  process.exitCode = 1;
} finally {
  await esbuild.stop();
}
