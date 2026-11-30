// 전역 float(workspace를 넘는 떠 있는 탭)의 저장·복원에서 renderer가 main에 요청하는 모양. 파일 schema 검증은
// main/workspace/global-floats.ts가 한다. 이 파일은 renderer도 부른다.

/** 전역 float 목록 복원. 입력이 없다. */
export const GLOBAL_FLOATS_READ_CHANNEL = "shell:global-floats-read";
/** 전역 float 목록 저장. 입력은 `{ floats }`이다. */
export const GLOBAL_FLOATS_SAVE_CHANNEL = "shell:global-floats-save";

export interface GlobalFloatRecord {
  /** 탭이 나온 workspace. `machine`은 그 workspace가 다른 기계의 것일 때의 기계 id다(없으면 이 컴퓨터). */
  workspace:
    | { kind: "home"; machine?: string }
    | { kind: "project"; id: string; machine?: string }
    | { kind: "app"; id: string; machine?: string };
  /** 탭 kind의 `toStored` 값(workspace layout 파일의 탭과 같다). main이 kind registry로 다시 검사한다. */
  tab: Record<string, unknown>;
  /** title bar 아래 창 몸통 왼쪽 위 기준 정수 CSS px(workspace layout의 float rect와 같다). */
  rect: { x: number; y: number; width: number; height: number };
  minimized: boolean;
  pinned?: true;
  /** 같은 값의 float이 패널 하나를 같이 쓴다(float stack, renderer shell/float-model.ts). */
  stack?: string;
  /** stack에서 지금 보이지 않는 구성원. */
  behind?: true;
}

type GlobalFloatsFailure = {
  ok: false;
  code: "invalid_input" | "unavailable" | "forbidden";
  message: string;
};

/** 아래에서 위 순서다. 파일이 없거나 틀리면 빈 목록이다. */
export type GlobalFloatsReadResult =
  | { ok: true; floats: GlobalFloatRecord[] }
  | GlobalFloatsFailure;

export type GlobalFloatsSaveResult = { ok: true } | GlobalFloatsFailure;
