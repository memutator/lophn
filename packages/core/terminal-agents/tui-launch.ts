import { err, ok, type Result } from "../../base/mod.ts";
import type { GuiHarness, TuiLaunch } from "../../protocol/acp/gui-session.ts";

export type TuiLauncher = {
  start(command: TuiLaunch): Promise<Result<void>>;
  onClose(listener: () => void): void;
  close(): void;
};

const NO_LAUNCHER = {
  code: "unavailable",
  message: "The terminal shell did not respond to the TUI launch request.",
} as const;

type Launch = {
  id: string;
  generation: number;
  peer?: TuiLauncher;
  started: boolean;
  finish(result: Result<void>): void;
  accept(peer: TuiLauncher): void;
};

export function createTuiLaunches(deps: {
  newId(): string;
  generation(ref: string): number | undefined;
  type(ref: string, text: string, generation: number): Promise<Result<void>>;
  after(ms: number, callback: () => void): () => void;
  started(
    ref: string,
    harness: GuiHarness,
    args: readonly string[],
    session: string | null,
    cwd: string | undefined,
  ): void;
  ended(ref: string): void;
}) {
  const launches = new Map<string, Launch>();
  return {
    async launch(
      ref: string,
      harness: GuiHarness,
      command: TuiLaunch,
      session: string | null,
    ): Promise<Result<void>> {
      const generation = deps.generation(ref);
      if (generation === undefined)
        return err({ code: "not_found", message: "The terminal is closed." });
      if (launches.has(ref))
        return err({
          code: "conflict",
          message: "A TUI launch is already in progress or running.",
        });
      const id = deps.newId();
      return await new Promise<Result<void>>((resolve) => {
        const launch: Launch = {
          id,
          generation,
          started: false,
          finish(result) {
            if (launches.get(ref) !== launch) return;
            launches.delete(ref);
            cancel();
            launch.peer?.close();
            if (launch.started) deps.ended(ref);
            resolve(result);
          },
          accept(peer) {
            launch.peer = peer;
            cancel();
            peer.onClose(() => launch.finish(err(NO_LAUNCHER)));
            void peer.start(command).then(
              (started) => {
                if (launches.get(ref) !== launch) return;
                if (!started.ok) return launch.finish(started);
                launch.started = true;
                deps.started(
                  ref,
                  harness,
                  [command.command, ...command.args],
                  session,
                  command.cwd,
                );
                resolve(ok(undefined));
              },
              () => launch.finish(err(NO_LAUNCHER)),
            );
          },
        };
        launches.set(ref, launch);
        const cancel = deps.after(5_000, () => launch.finish(err(NO_LAUNCHER)));
        void deps.type(ref, `__lophn_tui ${id}\r`, generation).then(
          (sent) => {
            if (!sent.ok && !launch.peer) launch.finish(sent);
          },
          () => launch.finish(err(NO_LAUNCHER)),
        );
      });
    },
    accept(ref: string, id: string, peer: TuiLauncher): boolean {
      const launch = launches.get(ref);
      if (
        launch?.id !== id ||
        launch.peer !== undefined ||
        launch.generation !== deps.generation(ref)
      )
        return false;
      launch.accept(peer);
      return true;
    },
    ownsForeground(ref: string): boolean {
      return launches.get(ref)?.peer !== undefined;
    },
    terminalChanged(ref: string) {
      const launch = launches.get(ref);
      if (launch !== undefined && launch.generation !== deps.generation(ref)) {
        launch.finish(err(NO_LAUNCHER));
      }
    },
    stop() {
      for (const launch of launches.values()) launch.finish(err(NO_LAUNCHER));
    },
  };
}
