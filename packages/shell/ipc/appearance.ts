// appearance(모드, 모드별 theme, accent, 글꼴, 글자 크기, 밀도)는 core 설정(`shell.*`)이고 theme은 그 설정의 항목
// (`shell.themes.<id>`, `<data root>/themes/<id>.json`)이다. main은 core 설정의 사본을 따라 모든 문서에 CSS를 넣고,
// renderer는 같은 설정을 core에서 읽고 main에서 이 창의 재질 적용 상태를 읽는다.
// 이 파일은 main·preload·renderer가 함께 부르므로 import가 없다.

/** theme 항목을 가진 folder 설정의 key. */
export const THEMES_SETTING_KEY = "shell.themes";
export const LINUX_GLASS_SETTING_KEY = "shell.linux_glass";

export const THEMES_FOLDER_CHANNEL = "shell:themes-folder";
export const WINDOW_MATERIAL_CHANNEL = "shell:window-material";
export const WINDOW_MATERIAL_CHANGED_CHANNEL = "shell:window-material-changed";

export interface WindowMaterialStatus {
  readonly platform: "mac" | "windows" | "linux" | "other";
  readonly mode: "light" | "dark";
  readonly glass: "off" | "native" | "compositor" | "wallpaper";
  readonly restartRequired: boolean;
}

export interface AppearanceApi {
  /** theme file 폴더를 OS 파일 관리자로 연다. */
  openThemesFolder(): void;
  windowMaterial(): Promise<WindowMaterialStatus | undefined>;
  onWindowMaterialChanged(
    listener: (status: WindowMaterialStatus) => void,
  ): () => void;
}
