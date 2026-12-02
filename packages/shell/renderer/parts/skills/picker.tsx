import { t } from "@lophn/i18n";
import { SearchFilter } from "@lophn/ui/input";
import { Popover } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { type ReactElement, useState } from "react";
import { type SkillChoice, skillKey } from "./catalog.ts";
import { DeploymentSkillDocument, SkillNameButton } from "./document.tsx";
import styles from "./skills.module.css";

export function SkillPicker({
  choices,
  trigger,
  selected,
  actionLabel = t("agents.button.select-skill"),
  onSelect,
}: {
  readonly choices: readonly SkillChoice[];
  readonly trigger: ReactElement;
  readonly selected?: string | null;
  readonly actionLabel?: string;
  readonly onSelect: (choice: SkillChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();
  const filtered = choices.filter((choice) =>
    `${choice.label} ${choice.description}`.toLowerCase().includes(needle),
  );

  function changeOpen(next: boolean): void {
    setOpen(next);
    if (!next) {
      setPreview(null);
      setQuery("");
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={changeOpen}
      placement="corner"
      trigger={trigger}
    >
      <div className={styles.picker}>
        <SearchFilter value={query} onChange={setQuery} />
        {filtered.length === 0 ? (
          <p className={styles.status}>
            {t("settings.empty.coding-skill-search")}
          </p>
        ) : (
          <div className={styles.choices}>
            {filtered.map((choice) => {
              const id = skillKey(choice.source);
              return (
                <div key={id} className={styles.choice}>
                  <div>
                    <SkillNameButton
                      expanded={preview === id}
                      onClick={() => setPreview(preview === id ? null : id)}
                    >
                      {choice.label}
                    </SkillNameButton>
                    <p className={styles.status}>{choice.description}</p>
                  </div>
                  <Button
                    size="sm"
                    variant={selected === id ? "primary" : "ghost"}
                    onClick={() => {
                      onSelect(choice);
                      changeOpen(false);
                    }}
                  >
                    {actionLabel}
                  </Button>
                  {preview === id ? (
                    <DeploymentSkillDocument source={choice.source} />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Popover>
  );
}
