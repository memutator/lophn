// 명함의 줄들. 목록 카드와 editor가 같이 쓴다. 명함은 core가 계산해 준 값을 그대로 보인다(목적은 두 화면이 따로 보인다).
import { t } from "@lophn/i18n";
import type { ReactElement } from "react";
import {
  type AgentRuntime,
  type AgentWorkspace,
  isHarnessRuntime,
  LOPHN_AGENT_HANDLE,
  type Modality,
} from "../../../../protocol/lophn-agent/agent-values.ts";
import { ProfileMark } from "../../browser/browser-chrome.tsx";
import { useBrowserProfiles } from "../../browser/profiles.tsx";
import {
  type HarnessList,
  runtimeName,
} from "../../parts/harnesses/harnesses.ts";
import { useHarnesses } from "../../parts/harnesses/use-harnesses.tsx";
import styles from "./agent-card.module.css";
import { formatHarnessModel } from "./model-picker-data.ts";
import type { AgentCardView } from "./source.ts";

export const modalityLabel = (modality: Modality): string =>
  modality === "text"
    ? t("agents.label.modality-text")
    : modality === "image"
      ? t("agents.label.modality-image")
      : t("agents.label.modality-file");

const replyLabel = (reply: AgentCardView["replies"][number]): string =>
  reply === "none"
    ? t("agents.label.reply-none")
    : t("agents.label.reply-result");

/**
 * agent의 범위 표시: 전역이거나 `<name> · project`·`<name> · app`이다. name은 그 workspace의 이름이다.
 * Home lophn은 범위가 없는 정의라 workspace가 null이어서 `home`으로 전역과 가른다.
 */
// runtime 이름은 문자열이다(plugin harness도 있다). 문구는 내장만 가져서 모르는 이름은 화면이 정할 때까지 이 문구 key를 쓴다.
function runtimeLabelOf(runtime: AgentRuntime, harnesses: HarnessList) {
  return (
    runtimeName(harnesses, runtime) ??
    t(`agents.label.runtime-${runtime}` as "agents.label.runtime-lophn")
  );
}

export const scopeLabel = (
  workspace: AgentWorkspace | null | undefined,
  name: string,
  home = false,
): string =>
  workspace === null || workspace === undefined
    ? t(home ? "agents.label.workspace-home" : "agents.label.workspace-lophn")
    : t(
        workspace.kind === "app"
          ? "agents.label.workspace-named-app"
          : "agents.label.workspace-named",
        { name },
      );

const list = (items: readonly string[]): string => items.join(", ");

/** workspaceName은 화면을 연 자리의 이름이다. 범위 agent는 그 자리에서만 보이므로 범위 workspace와 같다. */
export function CardFacts({
  card,
  workspaceName,
}: {
  card: AgentCardView;
  workspaceName: string;
}): ReactElement {
  // 기본이 아닌 profile만 보인다. 지워서 목록에 없는 profile은 기본으로 떨어지므로 보이지 않는다.
  const harnesses = useHarnesses();
  const profile = useBrowserProfiles().find(
    (one) => one.id === card.browserProfile,
  );
  return (
    <ul className={styles.facts} data-agent-card-facts="">
      <li data-card-scope="">
        {scopeLabel(
          card.workspace,
          workspaceName,
          card.handle === LOPHN_AGENT_HANDLE,
        )}
      </li>
      <li data-card-runtime="">
        {t("agents.label.card-runtime", {
          runtime: runtimeLabelOf(card.runtime, harnesses),
        })}
      </li>
      {card.model === undefined ? null : (
        <li data-card-model="">
          {card.model.price === null
            ? t("agents.label.card-model-line", {
                provider: isHarnessRuntime(card.model.provider as AgentRuntime)
                  ? runtimeLabelOf(card.model.provider, harnesses)
                  : card.model.provider,
                model:
                  formatHarnessModel({
                    model: card.model.model_name,
                    options: card.model.options,
                  }) ?? card.model.model_name,
              })
            : t("agents.label.card-model-priced", {
                provider: card.model.provider,
                model: card.model.model_name,
                input: card.model.price.input ?? "-",
                output: card.model.price.output ?? "-",
              })}
        </li>
      )}
      {profile === undefined ? null : (
        <li className={styles.profile} data-card-profile="">
          <ProfileMark profile={profile} />
          {t("browser.label.profile", { name: profile.name })}
        </li>
      )}
      <li data-card-modality="">
        {t("agents.label.card-modality", {
          input: list(card.modality.input.map(modalityLabel)),
          output: list(card.modality.output.map(modalityLabel)),
        })}
      </li>
      <li data-card-replies="">
        {t("agents.label.card-replies", {
          replies: list(card.replies.map(replyLabel)),
        })}
      </li>
      {card.diff.plus.length === 0 ? null : (
        <li data-card-plus="">
          {t("agents.label.card-plus", { items: list(card.diff.plus) })}
        </li>
      )}
      {card.diff.minus.length === 0 ? null : (
        <li data-card-minus="">
          {t("agents.label.card-minus", { items: list(card.diff.minus) })}
        </li>
      )}
      {card.notes.map((note) => (
        <li key={note} data-card-note="">
          {note}
        </li>
      ))}
    </ul>
  );
}
