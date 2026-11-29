import type { PluginFailure } from "../../protocol/plugins/mod.ts";
import type { Timers } from "./backends.ts";

// 창이 `plugins/report`로 올린 것 가운데 core가 메모리에만 두는 것이다.
// - registrations: 창마다 마지막 보고 하나(창이 닫혀도 지우지 않는다. `plugins/status`가 기여의 `fallback`을 읽는다).
// - rendered: `plugins/reload`가 기다리는 새 hash의 첫 render 결과를 모은다.

export type Registration = {
  slot: string;
  plugin: string;
  contribution: string;
  state: "on" | "fallback" | "off";
};

export type RenderResult = { windows: number; failures: PluginFailure[] };

export type PluginReports = {
  setRegistrations(
    window: string,
    registrations: readonly Registration[],
  ): void;
  registrations(): Registration[];
  // 창이 새 hash를 그렸다고 알렸다.
  rendered(window: string, report: { plugin: string; sha256: string }): void;
  // 창이 낸 실패(core가 적은 것)다.
  failed(failure: PluginFailure): void;
  // `ms` 동안 그 plugin과 hash의 render 보고와 실패를 모은다.
  collect(plugin: string, sha256: string, ms: number): Promise<RenderResult>;
};

export function createPluginReports(timers: Timers): PluginReports {
  const byWindow = new Map<string, readonly Registration[]>();
  const collectors = new Set<{
    plugin: string;
    sha256: string;
    windows: Set<string>;
    failures: PluginFailure[];
  }>();
  return {
    setRegistrations: (window, registrations) => {
      byWindow.set(window, registrations);
    },
    registrations: () => [...byWindow.values()].flat(),
    rendered(window, report) {
      for (const one of collectors) {
        if (one.plugin === report.plugin && one.sha256 === report.sha256) {
          one.windows.add(window);
        }
      }
    },
    failed(failure) {
      for (const one of collectors) {
        if (one.plugin === failure.plugin) one.failures.push(failure);
      }
    },
    collect(plugin, sha256, ms) {
      const one = {
        plugin,
        sha256,
        windows: new Set<string>(),
        failures: [] as PluginFailure[],
      };
      collectors.add(one);
      return new Promise((resolve) => {
        timers.set(() => {
          collectors.delete(one);
          resolve({ windows: one.windows.size, failures: one.failures });
        }, ms);
      });
    },
  };
}
