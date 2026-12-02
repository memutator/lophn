import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { useState } from "react";
import type { SkillDeployment } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import { actionIcons } from "../../../icons/mod.ts";
import {
  appSkillKey,
  appSkillName,
  type SkillCatalog,
  skillKey,
  skillMachineName,
} from "../../../parts/skills/catalog.ts";
import {
  DeploymentSkillDocument,
  SkillNameButton,
} from "../../../parts/skills/document.tsx";
import { SkillPicker } from "../../../parts/skills/picker.tsx";
import styles from "./agent-editor.module.css";

interface DeployedSkillsProps {
  readonly entries: readonly SkillDeployment[];
  readonly catalog: SkillCatalog;
  readonly onChange: (next: readonly SkillDeployment[]) => void;
}

export function DeploySkillMenu({
  entries,
  catalog,
  onChange,
}: DeployedSkillsProps) {
  const present = new Set(entries.map(appSkillKey));
  const choices = catalog.choices.filter(
    (choice) =>
      choice.source.kind === "app" && !present.has(appSkillKey(choice.source)),
  );
  const reason =
    choices.length > 0 || !catalog.loaded
      ? undefined
      : catalog.choices.length === 0
        ? t("agents.notice.deploy-none")
        : t("agents.notice.deploy-all");
  const picker = (
    <SkillPicker
      choices={choices}
      actionLabel={t("settings.button.coding-skill-deploy")}
      trigger={
        <Button
          size="sm"
          icon={actionIcons.add}
          disabled={choices.length === 0}
          data-action="deploy-skill"
        >
          {t("agents.button.deploy-skill")}
        </Button>
      }
      onSelect={({ source }) => {
        if (source.kind !== "app") return;
        const { kind: _kind, ...entry } = source;
        onChange([...entries, entry]);
      }}
    />
  );
  return reason === undefined ? (
    picker
  ) : (
    <Tooltip content={reason}>
      <span>{picker}</span>
    </Tooltip>
  );
}

export function DeployedSkills(props: DeployedSkillsProps) {
  return (
    <div data-deployed-skills="">
      <DeployedList {...props} />
      <div className={styles.rightEnd}>
        <DeploySkillMenu {...props} />
      </div>
    </div>
  );
}

export function DeployedList({
  entries,
  catalog,
  onChange,
}: DeployedSkillsProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const choices = new Map(
    catalog.choices.map((choice) => [skillKey(choice.source), choice]),
  );
  return (
    <div data-deployed-list="">
      {entries.length === 0 ? (
        <p className={styles.note}>{t("agents.empty.deployed-skills")}</p>
      ) : (
        <ul className={styles.toggleList}>
          {entries.map((entry) => {
            const key = appSkillKey(entry);
            const known = choices.get(key);
            const app = appSkillName(catalog, entry);
            const machine = skillMachineName(catalog, entry);
            const chip = [app, machine].filter(Boolean).join(" · ");
            const gone =
              known === undefined &&
              catalog.loaded &&
              entry.machine === undefined;
            return (
              <li
                key={key}
                className={styles.deployedRow}
                data-deployed={key}
                data-gone={gone ? "" : undefined}
              >
                <div className={styles.toggleMain}>
                  <SkillNameButton
                    expanded={preview === key}
                    onClick={() => setPreview(preview === key ? null : key)}
                  >
                    {entry.skill}
                  </SkillNameButton>
                  <span className={styles.toggleDetail}>
                    {known?.description ??
                      (gone ? t("agents.label.deployed-gone") : "")}
                  </span>
                </div>
                {chip === "" ? (
                  <span />
                ) : (
                  <span className={styles.chip}>{chip}</span>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  icon={actionIcons.remove}
                  onClick={() => {
                    setPreview(null);
                    onChange(entries.filter((one) => appSkillKey(one) !== key));
                  }}
                >
                  {t("agents.button.undeploy-skill")}
                </Button>
                {preview === key ? (
                  <DeploymentSkillDocument source={{ kind: "app", ...entry }} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
