// 설정을 선언한 plugin 하나의 form. 줄마다 이름과 설명이 왼쪽, 값 control이 오른쪽 끝 고정 열이다. 줄의 틀은 General과 같다.
import { t } from "@lophn/i18n";
import { Input, Select, Switch } from "@lophn/ui/input";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import type { PluginSettingValue } from "../../../../../protocol/plugins/settings.ts";
import { NamedControl } from "../general/named-control.tsx";
import styles from "../settings.module.css";
import { type FormField, type SettingField, settingValueOf } from "./model.ts";

interface SettingFormProps {
  readonly fields: readonly FormField[];
  readonly onSet: (id: string, value: PluginSettingValue) => void;
}

export function SettingForm({ fields, onSet }: SettingFormProps): ReactNode {
  return (
    <>
      {fields.map(({ field, value }) => (
        <FormLine
          key={field.id}
          field={field}
          value={value}
          onSet={(next) => onSet(field.id, next)}
        />
      ))}
    </>
  );
}

function rangeText(field: SettingField): string | null {
  if (field.type !== "number") return null;
  const { min, max } = field;
  if (min !== undefined && max !== undefined) {
    return t("settings.plugins.out-of-range", { min, max });
  }
  if (min !== undefined) return t("settings.plugins.min-only", { min });
  if (max !== undefined) return t("settings.plugins.max-only", { max });
  return null;
}

function FormLine({
  field,
  value,
  onSet,
}: {
  field: SettingField;
  value: PluginSettingValue;
  onSet: (value: PluginSettingValue) => void;
}) {
  // 선언에 맞지 않는 입력은 쓰지 않고 줄에 이유를 보인다.
  const [rejected, setRejected] = useState(false);
  function commit(raw: unknown): void {
    const fitted = settingValueOf(field, raw);
    setRejected(fitted === null);
    if (fitted !== null && fitted !== value) onSet(fitted);
  }
  const help = [field.description, rangeText(field)]
    .filter((part) => part !== undefined && part !== null)
    .join(" ");
  return (
    <li
      className={styles.line}
      data-plugin-setting={field.id}
      data-fit={field.type === "boolean" ? "" : undefined}
    >
      <NamedControl
        name={field.title}
        invalid={rejected}
        labelClass={styles.lineName}
      >
        {({ label, provide }) => (
          <>
            <div className={styles.lineMain}>
              {label}
              {help === "" ? null : (
                <span className={styles.lineHelp}>{help}</span>
              )}
              {rejected ? (
                <span className={styles.rejected} role="alert" data-rejected="">
                  {t("settings.plugins.rejected")}
                </span>
              ) : null}
            </div>
            <div className={styles.controlRow}>
              {provide(
                <Control
                  field={field}
                  value={value}
                  commit={commit}
                  onSet={onSet}
                />,
              )}
            </div>
          </>
        )}
      </NamedControl>
    </li>
  );
}

function Control({
  field,
  value,
  commit,
  onSet,
}: {
  field: SettingField;
  value: PluginSettingValue;
  commit: (raw: unknown) => void;
  onSet: (value: PluginSettingValue) => void;
}) {
  switch (field.type) {
    case "boolean":
      return (
        <Switch
          label={
            value === true
              ? t("settings.label.value-on")
              : t("settings.label.value-off")
          }
          checked={value === true}
          onCheckedChange={onSet}
        />
      );
    case "choice":
      return (
        <Select
          key={String(value)}
          options={(field.choices ?? []).map((choice) => ({
            value: choice.value,
            label: choice.title,
          }))}
          defaultValue={typeof value === "string" ? value : undefined}
          onValueChange={onSet}
        />
      );
    case "text":
    case "number":
      return (
        <TypedInput
          // 저장된 값이 바뀌면 입력 글도 그 값으로 다시 시작한다.
          key={String(value)}
          field={field}
          start={String(value)}
          commit={commit}
        />
      );
  }
}

function TypedInput({
  field,
  start,
  commit,
}: {
  field: SettingField;
  start: string;
  commit: (raw: unknown) => void;
}) {
  const [text, setText] = useState(start);
  const numeric = field.type === "number";
  function done(): void {
    commit(numeric ? (text.trim() === "" ? NaN : Number(text)) : text);
  }
  return (
    <Input
      value={text}
      type={numeric ? "number" : "text"}
      min={field.min}
      max={field.max}
      spellCheck={false}
      onChange={(event) => setText(event.target.value)}
      onBlur={done}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") done();
      }}
    />
  );
}
