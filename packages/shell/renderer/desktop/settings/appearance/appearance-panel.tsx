// Settings › Appearance. 화면 모양을 고른다: 모드, 모드별 theme, accent, 글꼴, 글자 크기, 문서 읽기 폭, 화면 밀도.
// 줄은 이름과 설명이 왼쪽이고 고르는 칸이 오른쪽 끝 고정 열이다. 고르면 바로 모든 문서에 적용된다.
// 글꼴 줄은 preset과 설치된 글꼴을 검색해 고르는 칸과, 그 글꼴에 있는 굵기를 고르는 칸이다.
// theme 줄은 내장 theme과 theme file을 고르고, 고른 file의 문제(틀린 값, 대비)를 줄 아래에 보인다.

import { type MessageKey, t } from "@lophn/i18n";
import type { ThemeProblem, Themes } from "@lophn/ui";
import { ErrorState, Loading, Skeleton } from "@lophn/ui/feedback";
import {
  FieldContext,
  SearchSelect,
  Select,
  SwatchPicker,
  Switch,
} from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { VisuallyHidden } from "@lophn/ui/shared";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { settingsList } from "../../../../../protocol/config/file.ts";
import {
  LINUX_GLASS_SETTING_KEY,
  THEMES_SETTING_KEY,
  type WindowMaterialStatus,
} from "../../../../ipc/appearance.ts";
import { useCoreRead } from "../../connection/core-read.ts";
import { effectiveOf, folderOf } from "../declared.ts";
import { NamedControl } from "../general/named-control.tsx";
import styles from "../settings.module.css";
import { useShellPrefs } from "../shell/store.tsx";
import {
  APPEARANCE_KEYS,
  appearanceValuesOf,
  themesOf,
} from "./core-source.ts";
import {
  APPEARANCE_ROWS,
  accentSwatch,
  applyAppearance,
  chooseFont,
  chosenTheme,
  fontChoiceOf,
  fontChoices,
  missingFontOf,
  missingThemeFont,
  themeChoices,
  themeFontOf,
  themeProblemsOf,
  weightsOf,
} from "./model.ts";
import type {
  AppearanceId,
  AppearanceSource,
  AppearanceValues,
  InstalledFont,
} from "./source.ts";

interface AppearancePanelProps {
  source: AppearanceSource;
}

/** 굵기 칸. 줄 이름은 글꼴 칸이 가지므로 이 칸의 이름은 보이지 않게 단다. */
function WeightSelect({
  name,
  weights,
  value,
  onChange,
}: {
  readonly name: string;
  readonly weights: readonly string[];
  readonly value: string;
  readonly onChange: (weight: string) => void;
}) {
  const id = useId();
  // 저장된 굵기가 이 글꼴에 없어도 칸이 비지 않게 선택지에 둔다.
  const shown = weights.includes(value) ? weights : [...weights, value].sort();
  return (
    <div className={styles.fontWeight}>
      <VisuallyHidden>
        <label htmlFor={id}>{t("settings.label.font-weight", { name })}</label>
      </VisuallyHidden>
      <FieldContext.Provider value={{ id, invalid: false }}>
        <Select
          options={shown.map((weight) => ({
            value: weight,
            label: t(`settings.label.weight-${weight}` as MessageKey),
          }))}
          value={value}
          onValueChange={onChange}
        />
      </FieldContext.Provider>
    </div>
  );
}

export function AppearancePanel({ source }: AppearancePanelProps) {
  const { loaded, reload } = useCoreRead(settingsList, {
    keys: [...APPEARANCE_KEYS],
  });
  const [failed, setFailed] = useState(false);
  const [material, setMaterial] = useState<WindowMaterialStatus>();
  const [savingGlass, setSavingGlass] = useState(false);
  useEffect(() => {
    let live = true;
    let updated = false;
    const unsubscribe = source.onWindowMaterialChanged?.((next) => {
      updated = true;
      if (live) setMaterial(next);
    });
    void source.windowMaterial?.().then(
      (initial) => {
        if (live && !updated) setMaterial(initial);
      },
      () => {
        if (live && !updated) setMaterial(undefined);
      },
    );
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, [source]);
  const { prefs, set: setPrefs } = useShellPrefs();
  // 설치된 글꼴. 읽기 전에는 null이고, 빈 목록이면 글꼴 칸을 열 때(사람이 누른 때) 다시 읽는다.
  const [fonts, setFonts] = useState<readonly InstalledFont[] | null>(null);
  const loadFonts = useCallback(() => {
    void source.fonts().then(setFonts);
  }, [source]);
  useEffect(loadFonts, [loadFonts]);

  // 읽은 값과 고를 수 있는 theme. theme file이 바뀌면 설정이 바뀐 것이라 값과 같이 다시 읽힌다.
  const read = useMemo(() => {
    if (loaded.state !== "ready") return null;
    const effective = effectiveOf(loaded.value);
    return {
      values: appearanceValuesOf(effective),
      themes: themesOf(folderOf(loaded.value, THEMES_SETTING_KEY)),
      linuxGlass: effective.get(LINUX_GLASS_SETTING_KEY) === true,
    };
  }, [loaded]);
  // 고른 값은 저장이 끝나기 전에도 바로 보인다. 여러 줄을 차례로 쓰는 동안 온 읽기는 아직 쓰지 않은 줄이 옛 값이라
  // 고른 값을 지우지 않는다. 다 쓴 뒤 온 읽기에는 쓴 값이 들어 있다.
  const [picked, setPicked] = useState<Partial<AppearanceValues>>({});
  const saving = useRef(0);
  useEffect(() => {
    if (saving.current === 0) setPicked({});
  }, [read]);
  const values = useMemo(
    () => (read === null ? null : { ...read.values, ...picked }),
    [read, picked],
  );
  useEffect(() => {
    if (values !== null) applyAppearance(values);
  }, [values]);
  const themes = read?.themes ?? null;
  const effectiveMode =
    values?.mode === "light" || values?.mode === "dark"
      ? values.mode
      : (material?.mode ??
        (globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"));

  async function choose(
    changes: readonly (readonly [AppearanceId, string])[],
  ): Promise<void> {
    setFailed(false);
    setPicked((was) => ({ ...was, ...Object.fromEntries(changes) }));
    // 글꼴 이름을 먼저, 그 이름을 쓰는 값을 나중에 둔다.
    saving.current += 1;
    let ok = true;
    for (const [id, value] of changes) {
      ok = (await source.choose(id, value)).ok;
      if (!ok) break;
    }
    saving.current -= 1;
    if (ok) return;
    // 저장하지 못했으면 저장된 값으로 돌아간다.
    setFailed(true);
    setPicked({});
    reload();
  }

  async function chooseLinuxGlass(enabled: boolean): Promise<void> {
    if (source.setLinuxGlass === undefined) return;
    setFailed(false);
    setSavingGlass(true);
    const result = await source.setLinuxGlass(enabled);
    if (!result.ok) setFailed(true);
    setSavingGlass(false);
    reload();
  }

  if (loaded.state === "failed") {
    return (
      <ErrorState
        target={t("settings.label.appearance-target")}
        onRetry={reload}
      />
    );
  }
  return (
    <div data-appearance="">
      <h1 className={styles.paneTitle}>{t("settings.label.tab-appearance")}</h1>
      <p className={styles.lead}>{t("settings.intro.appearance")}</p>
      <Loading loading={values === null} placeholder={<Skeleton lines={4} />}>
        <ul className={styles.lines}>
          {values === null
            ? null
            : APPEARANCE_ROWS.map((row) => (
                <li
                  key={row.id}
                  className={styles.line}
                  data-appearance-row={row.id}
                >
                  <NamedControl name={t(row.name)} labelClass={styles.lineName}>
                    {({ label, provide }) => (
                      <>
                        <div className={styles.lineMain}>
                          {label}
                          <span className={styles.lineHelp}>{t(row.help)}</span>
                        </div>
                        <div className={styles.lineControl}>
                          {row.control === "font" ? (
                            <FontControl
                              name={t(row.name)}
                              row={row}
                              values={values}
                              fonts={fonts}
                              themeFont={themeFontOf(
                                row,
                                values,
                                themes,
                                effectiveMode,
                              )}
                              provide={provide}
                              onOpen={() => {
                                if (fonts === null || fonts.length === 0) {
                                  loadFonts();
                                }
                              }}
                              onChoose={(changes) => void choose(changes)}
                            />
                          ) : row.control === "theme" ? (
                            <ThemeControl
                              row={row}
                              values={values}
                              themes={themes}
                              material={
                                material?.mode === row.mode
                                  ? material
                                  : undefined
                              }
                              provide={provide}
                              onChoose={(value) =>
                                void choose([[row.id, value]])
                              }
                            />
                          ) : (
                            provide(
                              row.control === "accent" ? (
                                <SwatchPicker
                                  label={t(row.name)}
                                  options={row.options.map((option) => ({
                                    value: option.value,
                                    label: t(option.label),
                                    swatch: accentSwatch(
                                      option.value,
                                      values,
                                      themes,
                                    ),
                                  }))}
                                  custom={{
                                    label: t("settings.label.accent-custom"),
                                  }}
                                  value={values[row.id]}
                                  onValueChange={(value) =>
                                    void choose([[row.id, value]])
                                  }
                                />
                              ) : (
                                <Select
                                  options={row.options.map((option) => ({
                                    value: option.value,
                                    label: t(option.label),
                                  }))}
                                  value={values[row.id]}
                                  onValueChange={(value) =>
                                    void choose([[row.id, value]])
                                  }
                                />
                              ),
                            )
                          )}
                        </div>
                      </>
                    )}
                  </NamedControl>
                </li>
              ))}
          {read !== null &&
          material?.platform === "linux" &&
          source.setLinuxGlass !== undefined ? (
            <li className={styles.line} data-appearance-row="linux-glass">
              <div className={styles.lineMain}>
                <span className={styles.lineName}>
                  {t("settings.label.linux-glass")}
                </span>
                <span className={styles.lineHelp}>
                  {t("settings.appearance.linux-glass-help")}
                </span>
                {material.restartRequired ? (
                  <span className={styles.lineHelp} role="status">
                    {t("settings.appearance.linux-glass-restart")}
                  </span>
                ) : null}
              </div>
              <div className={styles.endSlot}>
                <Switch
                  label={t(
                    read.linuxGlass
                      ? "settings.label.value-on"
                      : "settings.label.value-off",
                  )}
                  checked={read.linuxGlass}
                  disabled={savingGlass}
                  onCheckedChange={(enabled) => void chooseLinuxGlass(enabled)}
                />
              </div>
            </li>
          ) : null}
          {values === null ? null : (
            <li className={styles.line} data-appearance-row="themes-folder">
              <div className={styles.lineMain}>
                <span className={styles.lineName}>
                  {t("settings.label.themes-folder")}
                </span>
                <span className={styles.lineHelp}>
                  {t("settings.appearance.themes-folder-help")}
                </span>
                {themes?.broken.map((broken) => (
                  <span
                    key={broken.id}
                    className={styles.lineHelp}
                    data-theme-broken={broken.id}
                  >
                    {t("settings.appearance.theme-broken", {
                      id: broken.id,
                      reason: t(
                        `settings.reason.theme-${broken.reason}` as MessageKey,
                      ),
                    })}
                  </span>
                ))}
              </div>
              <div className={styles.endSlot}>
                <Button
                  variant="secondary"
                  onClick={() => source.openThemesFolder()}
                >
                  {t("settings.label.open-themes-folder")}
                </Button>
              </div>
            </li>
          )}
          {values === null ? null : (
            <li className={styles.line} data-appearance-row="taskbar">
              <div className={styles.lineMain}>
                <span className={styles.lineName}>
                  {t("settings.label.taskbar")}
                </span>
                <span className={styles.lineHelp}>
                  {t("settings.appearance.taskbar-help")}
                </span>
              </div>
              <div className={styles.endSlot}>
                <Switch
                  label={t(
                    prefs.taskbar
                      ? "settings.label.value-on"
                      : "settings.label.value-off",
                  )}
                  checked={prefs.taskbar}
                  onCheckedChange={(on) => setPrefs("taskbar", on)}
                />
              </div>
            </li>
          )}
        </ul>
        {failed ? (
          <p className={styles.rejected} role="alert" data-failed="">
            {t("settings.error.value-not-saved")}
          </p>
        ) : null}
      </Loading>
    </div>
  );
}

type AppearanceRow = (typeof APPEARANCE_ROWS)[number];

/** 글꼴 줄의 두 칸: preset과 설치된 글꼴을 검색해 고르는 칸, 그 글꼴의 굵기 칸. */
function FontControl({
  name,
  row,
  values,
  fonts,
  themeFont,
  provide,
  onOpen,
  onChoose,
}: {
  readonly name: string;
  readonly row: AppearanceRow;
  readonly values: AppearanceValues;
  readonly fonts: readonly InstalledFont[] | null;
  readonly themeFont: string | undefined;
  readonly provide: (control: ReactNode) => ReactNode;
  readonly onOpen: () => void;
  readonly onChoose: (
    changes: readonly (readonly [AppearanceId, string])[],
  ) => void;
}) {
  const choice = fontChoiceOf(row, values);
  const weights = weightsOf(row, choice, fonts, themeFont);
  const missing =
    choice === "theme"
      ? missingThemeFont(themeFont, fonts)
      : missingFontOf(row, values, fonts);
  return (
    <>
      <div className={styles.fontControl}>
        <div className={styles.fontFamily}>
          {provide(
            <SearchSelect
              label={name}
              options={fontChoices(row, values, fonts).map((option) => ({
                value: option.value,
                label: option.preset
                  ? t(option.label as MessageKey)
                  : option.label,
                ...(option.missing
                  ? { note: t("settings.label.font-not-installed") }
                  : {}),
              }))}
              value={choice}
              onOpenChange={(open) => open && onOpen()}
              onValueChange={(next) =>
                onChoose(chooseFont(row, values, next, fonts, themeFont))
              }
            />,
          )}
        </div>
        {weights === undefined || row.weightId === undefined ? null : (
          <WeightSelect
            name={name}
            weights={weights}
            value={values[row.weightId]}
            onChange={(weight) => onChoose([[row.weightId!, weight]])}
          />
        )}
      </div>
      {missing === undefined ? null : (
        <p className={styles.lineHelp} data-font-missing="">
          {t("settings.appearance.font-missing", { name: missing })}
        </p>
      )}
    </>
  );
}

// 문제가 많으면 처음 몇 개만 보이고 나머지는 수로 말한다.
const SHOWN_PROBLEMS = 3;

function problemText(problem: ThemeProblem): string {
  switch (problem.kind) {
    case "unknown_path":
      return t("settings.appearance.theme-problem-unknown-path", {
        path: problem.path,
      });
    case "bad_value":
      return t("settings.appearance.theme-problem-bad-value", {
        path: problem.path,
      });
    case "bad_shape":
      return t("settings.appearance.theme-problem-bad-shape", {
        field: `shape.${problem.field}`,
      });
    case "bad_style":
      return t("settings.appearance.theme-problem-bad-shape", {
        field: problem.path,
      });
    case "bad_font":
      return t("settings.appearance.theme-problem-bad-font", {
        field: problem.field,
      });
    case "contrast":
      return t("settings.appearance.theme-problem-contrast", {
        foreground: problem.foreground,
        background: problem.background,
        ratio: String(problem.ratio),
        minimum: String(problem.minimum),
      });
  }
}

/** theme 줄: 그 모드의 theme을 고르는 칸과, 고른 file theme의 문제·없는 file 안내. */
function ThemeControl({
  row,
  values,
  themes,
  material,
  provide,
  onChoose,
}: {
  readonly row: AppearanceRow;
  readonly values: AppearanceValues;
  readonly themes: Themes | null;
  readonly material: WindowMaterialStatus | undefined;
  readonly provide: (control: ReactNode) => ReactNode;
  readonly onChoose: (value: string) => void;
}) {
  const choices = themeChoices(row, values, themes);
  const missing = choices.find(
    (choice) => choice.missing && choice.value === values[row.id],
  );
  const problems = themeProblemsOf(row, values, themes);
  const chosen = chosenTheme(row, values, themes);
  const shaped =
    chosen !== undefined &&
    (Object.keys(chosen.shape).length > 0 ||
      Object.keys(chosen.surfaces).length > 0 ||
      Object.keys(chosen.states).length > 0 ||
      chosen.window !== undefined);
  return (
    <>
      {provide(
        <Select
          options={choices.map((choice) => ({
            value: choice.value,
            label: choice.missing
              ? t("settings.label.theme-not-found", { name: choice.name })
              : choice.file
                ? t("settings.label.theme-file", { name: choice.name })
                : choice.name,
          }))}
          value={values[row.id]}
          onValueChange={onChoose}
        />,
      )}
      {shaped ? (
        <p className={styles.lineHelp} data-theme-shape="">
          {t("settings.appearance.theme-shape")}
        </p>
      ) : null}
      {material?.glass === "wallpaper" ? (
        <p className={styles.lineHelp} role="status">
          {t("settings.appearance.glass-wallpaper")}
        </p>
      ) : material?.glass === "compositor" ? (
        <p className={styles.lineHelp} role="status">
          {t("settings.appearance.glass-compositor")}
        </p>
      ) : null}
      {missing === undefined ? null : (
        <p className={styles.lineHelp} data-theme-missing="">
          {t("settings.appearance.theme-missing", { name: missing.name })}
        </p>
      )}
      {problems.slice(0, SHOWN_PROBLEMS).map((problem, index) => (
        <p key={index} className={styles.lineHelp} data-theme-problem="">
          {problemText(problem)}
        </p>
      ))}
      {problems.length > SHOWN_PROBLEMS ? (
        <p className={styles.lineHelp}>
          {t("settings.appearance.theme-more", {
            count: String(problems.length - SHOWN_PROBLEMS),
          })}
        </p>
      ) : null}
    </>
  );
}
