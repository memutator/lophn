// 사람 글 속 `@` 언급 범위(`text.mentions`)를 칩으로 그린다. 범위가 글과 맞지 않는 언급은 `fitMentions`로
// 걸러 글 그대로 두고, 범위 밖 조각은 `ArtifactText`처럼 artifact path만 link로 그린다.
import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { FileIcon, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { Fragment, type ReactElement, type ReactNode } from "react";
import {
  fitMentions,
  type Mention,
} from "../../../../protocol/lophn-agent/content-block.ts";
import {
  commonIcons,
  conversationIcons,
  paletteIcons,
  pluginIconOf,
} from "../../icons/mod.ts";
import { useSlot } from "../../plugins/slot.tsx";
import { pathOfUri } from "../attachments.ts";
import chipStyles from "../mentions/chip-content.module.css";
import { MentionChipContent } from "../mentions/chip-content.tsx";
import {
  MENTION_SOURCE_SLOT,
  type MentionContent,
  type MentionSourceSpec,
} from "../mentions/source.ts";
import {
  type ArtifactsSlice,
  artifactPieces,
  useArtifactReload,
} from "./artifact-text.tsx";
import styles from "./message-body.module.css";

interface MentionTextProps {
  text: string;
  mentions?: readonly Mention[] | undefined;
  artifacts?: ArtifactsSlice | undefined;
  onOpenFile?: ((path: string) => void) | undefined;
  /** 같은 메시지의 `resource` block에서 `uri`에 맞는 글을 찾는다. */
  resourceTextOf?: ((uri: string) => string | undefined) | undefined;
  onOpenContent?: ((content: MentionContent) => void) | undefined;
}

function fileBasename(name: string): string {
  const trimmed = name.endsWith("/") ? name.replace(/\/+$/, "") : name;
  const slash = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  const base = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
  return base || name;
}

function cliIconOf(kind: Mention["kind"]) {
  switch (kind) {
    case "agent":
      return conversationIcons.taskAgent;
    case "resource":
      return commonIcons.openLink;
    case "skill":
      return conversationIcons.skill;
    case "app":
      return paletteIcons.app;
    default:
      return conversationIcons.attach;
  }
}

function MentionChip({
  mention,
  spec,
  onOpenFile,
  resourceTextOf,
  onOpenContent,
}: {
  mention: Mention;
  spec: MentionSourceSpec | undefined;
  onOpenFile: ((path: string) => void) | undefined;
  resourceTextOf: ((uri: string) => string | undefined) | undefined;
  onOpenContent: ((content: MentionContent) => void) | undefined;
}): ReactElement {
  const size = iconPixels("small");
  let icon: ReactNode;
  let label: string;
  let onClick: (() => void) | undefined;
  let tooltip: string | undefined;

  if (mention.source === "file") {
    const folder = mention.kind === "folder";
    const base = fileBasename(mention.name);
    icon = <FileIcon name={base} folder={folder} size={size} />;
    label = base;
    const filePath =
      !folder && mention.uri !== undefined ? pathOfUri(mention.uri) : null;
    if (filePath !== null && onOpenFile !== undefined) {
      onClick = () => onOpenFile(filePath);
    }
    tooltip = mention.name;
  } else if (mention.source === "cli") {
    icon = <Icon icon={cliIconOf(mention.kind)} pixels={size} />;
    label = mention.name;
    tooltip = mention.uri;
  } else {
    icon = (
      <Icon
        icon={
          spec === undefined
            ? conversationIcons.attach
            : pluginIconOf(spec.icon)
        }
        pixels={size}
      />
    );
    label = mention.name;
    const resourceText =
      mention.uri === undefined ? undefined : resourceTextOf?.(mention.uri);
    if (
      mention.uri !== undefined &&
      resourceText !== undefined &&
      onOpenContent !== undefined
    ) {
      const uri = mention.uri;
      onClick = () =>
        onOpenContent({
          title: mention.name,
          uri,
          text: resourceText,
          truncated: mention.truncated === true,
        });
    }
    const sourceTitle =
      spec?.title ?? t("conversation.label.mention-source-unknown");
    tooltip =
      onClick !== undefined
        ? t(
            mention.truncated === true
              ? "conversation.label.mention-chip-preview-truncated"
              : "conversation.label.mention-chip-preview",
            { source: sourceTitle },
          )
        : mention.truncated === true
          ? t("conversation.label.mention-chip-truncated", {
              source: sourceTitle,
            })
          : sourceTitle;
  }

  const attrs = {
    className: styles.mention,
    "data-mention-source": mention.source,
    ...(mention.kind === undefined
      ? {}
      : { "data-mention-kind": mention.kind }),
    ...(mention.truncated === true ? { "data-mention-truncated": "" } : {}),
  };
  const fallback = (
    <>
      <span className={styles.mentionIcon}>{icon}</span>
      <span className={styles.mentionLabel}>{label}</span>
    </>
  );
  const body = (
    <>
      {mention.source === "file" || mention.source === "cli" ? (
        fallback
      ) : (
        <>
          <span className={chipStyles.custom} inert>
            <MentionChipContent mention={mention} surface="transcript" />
          </span>
          <span className={chipStyles.fallback}>{fallback}</span>
        </>
      )}
      {mention.truncated === true ? (
        <span className={styles.mentionTruncated}>
          {t("conversation.label.mention-truncated")}
        </span>
      ) : null}
    </>
  );
  const chip =
    onClick === undefined ? (
      <span {...attrs}>{body}</span>
    ) : (
      <button type="button" {...attrs} onClick={onClick}>
        {body}
      </button>
    );
  return tooltip === undefined ? (
    chip
  ) : (
    <Tooltip content={tooltip}>{chip}</Tooltip>
  );
}

export function MentionText({
  text,
  mentions,
  artifacts,
  onOpenFile,
  resourceTextOf,
  onOpenContent,
}: MentionTextProps): ReactElement {
  useArtifactReload(text, artifacts);
  const registrations = useSlot(MENTION_SOURCE_SLOT);
  const fitted = fitMentions(text, mentions);
  if (fitted === undefined) {
    const pieces =
      artifacts === undefined ? undefined : artifactPieces(text, artifacts);
    return <p className={styles.text}>{pieces ?? text}</p>;
  }
  const specs = new Map<string, MentionSourceSpec>();
  for (const registration of registrations) {
    const spec = registration.render as MentionSourceSpec | undefined;
    if (spec !== undefined && typeof spec.id === "string") {
      specs.set(spec.id, spec);
    }
  }
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const mention of fitted) {
    if (mention.start > at) {
      const slice = text.slice(at, mention.start);
      pieces.push(
        <Fragment key={`t:${at}`}>
          {(artifacts === undefined
            ? undefined
            : artifactPieces(slice, artifacts)) ?? slice}
        </Fragment>,
      );
    }
    pieces.push(
      <MentionChip
        key={`m:${mention.start}`}
        mention={mention}
        spec={specs.get(mention.source)}
        onOpenFile={onOpenFile}
        resourceTextOf={resourceTextOf}
        onOpenContent={onOpenContent}
      />,
    );
    at = mention.end;
  }
  if (at < text.length) {
    const slice = text.slice(at);
    pieces.push(
      <Fragment key={`t:${at}`}>
        {(artifacts === undefined
          ? undefined
          : artifactPieces(slice, artifacts)) ?? slice}
      </Fragment>,
    );
  }
  return <p className={styles.text}>{pieces}</p>;
}
