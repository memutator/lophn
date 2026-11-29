// 파일 탭의 머리 조각. card 안이면 FileFrame이 이 조각들을 card 머리 줄(parts/card-head)에 올리고
// (파일 정보·저장 상태·Info는 ⋯ 앞, Delete는 ⋯ 메뉴 맨 위), card 밖(floated 패널, detached 창)이면 ViewBar
// (parts/view-bar) 한 줄에 그린다. 경로는 card의 breadcrumb에 있다.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from "react";
import { Button, IconButton } from "@lophn/ui/primitives";
import { StatusMark } from "@lophn/ui/feedback";
import { Menu, MenuIcon, type MenuItem } from "@lophn/ui/overlay";
import { t } from "@lophn/i18n";

import {
  commonIcons,
  editorIcons,
  shellIcons,
  workspaceIcons,
} from "../icons/mod.ts";
import type { SaveState } from "./save-state.ts";
import {
  CardHeadContext,
  type CardHeadSetter,
  type CardHeadSpec,
} from "../parts/card-head/card-head.tsx";
import styles from "./view-bar.module.css";

interface FileMetaProps {
  outside: boolean;
  /** 파일 종류와 크기 같은 짧은 정보. */
  meta: string | null;
  /** 검색 결과로 열린 줄. */
  line?: number;
}

/** view bar 왼쪽: project 밖 표시, 파일 정보, 열린 줄. */
export function FileMeta({ outside, meta, line }: FileMetaProps) {
  return (
    <span className={styles.meta}>
      {outside ? (
        <span className={styles.outside}>{t("document.label.outside")}</span>
      ) : null}
      {meta === null ? null : <span className={styles.text}>{meta}</span>}
      {line === undefined ? null : (
        <span className={styles.lineMark}>
          {t("document.label.line", { line })}
        </span>
      )}
    </span>
  );
}

interface SaveMarkProps {
  state: SaveState;
  /** 충돌 표시를 누르면 충돌 toast를 다시 보인다. */
  onConflict?: () => void;
  onRetry?: () => void;
}

/** 저장 상태. 저장됨과 저장 중은 흐린 글, 충돌과 실패는 경고 표시다. */
function SaveMark({ state, onConflict, onRetry }: SaveMarkProps) {
  if (state === "conflict") {
    return (
      <Button variant="ghost" size="sm" onClick={onConflict}>
        <StatusMark tone="warning" label={t("document.label.conflict")} />
      </Button>
    );
  }
  if (state === "failed" || state === "unknown") {
    return (
      <Button variant="ghost" size="sm" onClick={onRetry}>
        <StatusMark tone="critical" label={t("document.label.not-saved")} />
      </Button>
    );
  }
  return (
    <span className={styles.save} data-save-state={state}>
      {state === "saving"
        ? t("document.label.saving")
        : t("document.label.saved")}
    </span>
  );
}

/** 같은 file을 여는 viewer 후보 하나. title은 사람에게 보이는 이름이다. */
export interface ViewerCandidate {
  id: string;
  title: string;
  source: "builtin" | "plugin" | "app";
}

/** 후보가 둘 이상일 때만 `DocumentView`가 내린다. 없으면 고르기를 그리지 않는다. */
export interface ViewerChoiceValue {
  candidates: readonly ViewerCandidate[];
  chosen: string;
  onChoose: (id: string) => void;
}

export const ViewerChoiceContext = createContext<ViewerChoiceValue | null>(
  null,
);

/** 지금 viewer 이름을 단 작은 단추. 누르면 후보를 보이고 고른 것에 표시가 붙는다. 내장은 늘 후보에 있다. */
export function ViewerChoice() {
  const value = useContext(ViewerChoiceContext);
  if (value === null) return null;
  const current = value.candidates.find((one) => one.id === value.chosen);
  return (
    <Menu
      trigger={
        <Button
          variant="ghost"
          size="sm"
          trailingIcon={commonIcons.collapse}
          aria-label={t("document.button.viewer")}
          data-viewer-choice=""
        >
          {current?.title ?? ""}
        </Button>
      }
      items={value.candidates.map((one) => ({
        id: one.id,
        label: one.title,
        leading:
          one.id === value.chosen ? (
            <MenuIcon icon={shellIcons.current} />
          ) : (
            <MenuIcon />
          ),
        ...(one.source === "builtin"
          ? { shortcut: t("document.label.viewer-builtin") }
          : {}),
      }))}
      onSelect={value.onChoose}
    />
  );
}

/**
 * `DocumentView`가 viewer 후보가 둘 이상일 때 본문을 감싼다. card 안이면 본문이 머리 줄에 올리는 것(`useCardHead`)에 `ViewerChoice`를
 * 맨 앞에 덧붙인다: 머리 줄은 본문 밖에서 그려져 context가 닿지 않아서다. card 밖이면 context로 내려 `FileActions`와 `ViewBar`가 그린다.
 */
export function ViewerChoiceScope({
  value,
  children,
}: {
  value: ViewerChoiceValue | null;
  children: ReactNode;
}) {
  const parent = useContext(CardHeadContext);
  const spec = useRef<CardHeadSpec | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const push = useCallback(() => {
    if (parent === null) return;
    const now = spec.current;
    const choice = latest.current;
    parent(
      now === null || choice === null
        ? now
        : {
            ...now,
            actions: (
              <>
                <ViewerChoiceContext.Provider value={choice}>
                  <ViewerChoice />
                </ViewerChoiceContext.Provider>
                {now.actions}
              </>
            ),
          },
    );
  }, [parent]);
  const setter = useCallback<CardHeadSetter>(
    (next) => {
      spec.current = next;
      push();
    },
    [push],
  );
  // 고른 것이 바뀌어도 본문은 머리 줄을 다시 올리지 않으므로 여기서 다시 올린다.
  useEffect(push, [push, value]);
  if (parent === null) {
    return (
      <ViewerChoiceContext.Provider value={value}>
        {children}
      </ViewerChoiceContext.Provider>
    );
  }
  return (
    <CardHeadContext.Provider value={setter}>
      {children}
    </CardHeadContext.Provider>
  );
}

interface FileActionsProps {
  /** 글 파일만 저장 상태가 있다. 이미지와 pdf는 보기만 한다. */
  state: SaveState | null;
  infoOpen: boolean;
  onInfo: () => void;
  onConflict?: () => void;
  onRetry?: () => void;
}

/** 저장 상태와 Info 단추. card 머리에서는 ⋯ 앞에 놓인다. */
export function FileActions({
  state,
  infoOpen,
  onInfo,
  onConflict,
  onRetry,
}: FileActionsProps) {
  return (
    <>
      <ViewerChoice />
      {state === null ? (
        <span className={styles.save}>{t("document.label.view-only")}</span>
      ) : (
        <SaveMark state={state} onConflict={onConflict} onRetry={onRetry} />
      )}
      <IconButton
        icon={workspaceIcons.infoPanel}
        label={t("document.button.info")}
        size="sm"
        aria-pressed={infoOpen}
        variant={infoOpen ? "secondary" : "ghost"}
        data-document-info=""
        onClick={onInfo}
      />
    </>
  );
}

/** card 머리 ⋯ 메뉴 맨 위에 올리는 항목. id는 탭 기본 항목과 겹치지 않게 접두어를 단다. */
export function fileMenuItems(): readonly MenuItem[] {
  return [
    {
      id: "file:delete",
      label: t("document.button.delete"),
      leading: <MenuIcon icon={workspaceIcons.trash} />,
    },
  ];
}

/** card 밖 view bar의 … menu. */
export function FileMenu({ onDelete }: { onDelete: () => void }) {
  return (
    <Menu
      trigger={
        <IconButton
          icon={editorIcons.menu}
          label={t("document.button.menu")}
          size="sm"
          data-document-menu=""
        />
      }
      items={fileMenuItems()}
      onSelect={(id) => {
        if (id === "file:delete") onDelete();
      }}
    />
  );
}
