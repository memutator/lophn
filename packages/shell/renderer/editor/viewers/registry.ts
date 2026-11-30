// slot `shell.file_viewer`에 서는 file 화면. 내장 viewer가 확장자(없으면 file 이름)로 서고 plugin의 `file_viewer` 기여가 같은 key에 더한다.
// 같은 file을 여는 것이 여럿이면 탭에서 사람이 고른다(`ViewerChoice`). 내장은 늘 선택지에 남고 고르기 전에는 내장이 연다.
import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";
import type {
  AppConverter,
  Converter,
  PluginRender,
} from "../../plugins/converters.ts";
import { appRegistration } from "../../plugins/registry.ts";
import { extensionOf, FILE_KIND_EXTENSIONS, fileNameOf } from "../model.ts";
import { appFileViewOf } from "./app-file-view.tsx";

const SLOT = "shell.file_viewer";

/** 내장 등록의 `render`다. `DocumentView`가 이름으로 `TextFileView`·`MediaFileView`를 그린다: 저장 session과 `FileFrame`이 필요해 plugin이 받는 값으로 줄일 수 없다. */
export type BuiltinViewerName = "markdown" | "text" | "image" | "pdf";

const BUILTIN_KEYS: readonly (readonly [
  BuiltinViewerName,
  readonly string[],
])[] = [
  ["markdown", FILE_KIND_EXTENSIONS.markdown],
  ["image", FILE_KIND_EXTENSIONS.image],
  ["pdf", FILE_KIND_EXTENSIONS.pdf],
  ["text", ["*"]],
];

export const BUILTIN_FILE_VIEWERS: readonly SlotRegistration[] =
  BUILTIN_KEYS.flatMap(([name, keys]) =>
    keys.map(
      (key): SlotRegistration => ({
        slot: SLOT,
        owner: { kind: "builtin" },
        contribution: `builtin:${name}`,
        priority: 0,
        key,
        render: name,
      }),
    ),
  );

/** plugin 등록과 기억이 서는 key. 전체 이름(`package.json`, `Dockerfile`)이 먼저이고 점 없는 소문자 확장자(`json`)가 뒤다. */
export function viewerKeysOf(path: string): string[] {
  const name = fileNameOf(path);
  const extension = extensionOf(path);
  return extension === null ? [name] : [name, extension];
}

/** 설정 `shell.file_viewers`에 적는 id. 내장은 `builtin:<이름>`, 나머지는 command id·탭 kind 이름과 같은 꼴이다. */
export function viewerIdOf(registration: SlotRegistration): string {
  const { owner } = registration;
  if (owner.kind === "plugin") {
    return `plugin.${owner.plugin}.${registration.contribution}`;
  }
  if (owner.kind === "app") {
    return `app.${owner.app}.${registration.contribution}`;
  }
  return registration.contribution;
}

/** 그 file을 여는 후보. 맞는 내장 하나가 맨 앞이고(확장자의 것, 없으면 text), 뒤는 slot에서 받은 plugin·앱 등록이다(같은 등록은 한 번). */
export function viewerCandidates(
  path: string,
  registrations: readonly SlotRegistration[],
): SlotRegistration[] {
  const extension = extensionOf(path);
  const builtin =
    BUILTIN_FILE_VIEWERS.find((one) => one.key === extension) ??
    BUILTIN_FILE_VIEWERS.find((one) => one.key === "*");
  return [
    ...(builtin === undefined ? [] : [builtin]),
    ...new Set(registrations.filter((one) => one.owner.kind !== "builtin")),
  ];
}

/** `file_viewer` 기여마다 `match`의 key 하나에 등록 하나. loader가 plugin 하나의 기여를 모아 `replacePlugin`에 준다. */
export const fileViewerConverter: Converter<"file_viewer"> = (
  contribution,
  ctx,
) => {
  const keys = matchingKeys(contribution.match);
  const render: PluginRender = {
    plugin: ctx.plugin,
    name: ctx.name,
    sha256: ctx.sha256,
    contribution,
    value: ctx.exportOf(contribution.body.component),
  };
  return keys.map(
    (key): SlotRegistration => ({
      slot: SLOT,
      owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
      contribution: contribution.id,
      title: contribution.title,
      priority: 100,
      key,
      render,
    }),
  );
};

function matchingKeys(match: {
  extensions?: readonly string[];
  names?: readonly string[];
}): string[] {
  return [...(match.extensions ?? []), ...(match.names ?? [])];
}

export const appFileViewerConverter: AppConverter<"file_viewer"> = (
  contribution,
  { app, name, release },
) =>
  matchingKeys(contribution.match).map((key) => ({
    ...appRegistration(SLOT, {
      app,
      name,
      release,
      contribution,
      value: appFileViewOf({ app, name, release, contribution }),
    }),
    key,
  }));
