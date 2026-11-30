import { err, ok, type Result } from "../../base/mod.ts";
import type { GuiHarness, TuiLaunch } from "../../protocol/acp/gui-session.ts";

export type TuiLauncher = {
  start(command: TuiLaunch): Promise<Result<void>>;
  requestStop(): void;
  onExit(listener: () => void): void;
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
  foreground: boolean;
  process: string | null;
  announce(): void;
  requestStop(): Promise<Result<void>>;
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
  const lost = {
    code: "unavailable",
    message:
      "The TUI launcher disconnected before confirming that the coding agent exited.",
  } as const;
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
        const exit = Promise.withResolvers<Result<void>>();
        let stopRequested = false;
        const launch: Launch = {
          id,
          generation,
          started: false,
          foreground: false,
          process: null,
          announce() {
            launch.foreground = true;
            deps.started(
              ref,
              harness,
              [command.command, ...command.args],
              session,
              command.cwd,
            );
          },
          requestStop() {
            if (!stopRequested && launch.peer !== undefined) {
              stopRequested = true;
              launch.peer.requestStop();
            }
            return exit.promise;
          },
          finish(result) {
            if (launches.get(ref) !== launch) return;
            launches.delete(ref);
            cancel();
            launch.peer?.close();
            if (launch.foreground) deps.ended(ref);
            exit.resolve(result);
            resolve(result);
          },
          accept(peer) {
            launch.peer = peer;
            cancel();
            peer.onExit(() => launch.finish(ok(undefined)));
            peer.onClose(() => {
              // Keep a known child reserved until the terminal closes. A broken socket does not prove it exited.
              if (launch.started) exit.resolve(err(lost));
              else launch.finish(err(NO_LAUNCHER));
            });
            void peer.start(command).then(
              (started) => {
                if (launches.get(ref) !== launch) return;
                if (!started.ok) return launch.finish(started);
                launch.started = true;
                launch.announce();
                resolve(ok(undefined));
              },
              () => launch.finish(err(NO_LAUNCHER)),
            );
          },
        };
        launches.set(ref, launch);
        const cancel = deps.after(5_000, () => launch.finish(err(NO_LAUNCHER)));
        void deps.type(ref, ` __lophn_tui ${id}\r`, generation).then(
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
    managed(ref: string): { stop(): Promise<Result<void>> } | null {
      const launch = launches.get(ref);
      return launch?.peer === undefined ? null : { stop: launch.requestStop };
    },
    foreground(ref: string, argv: readonly string[] | null): boolean {
      const launch = launches.get(ref);
      if (launch?.peer === undefined) return false;
      if (argv === null) {
        launch.foreground = false;
        return false;
      }
      // Linux gives the launcher argv and nonce. macOS supplies a name, and
      // Windows the detected CLI argv, so retain the first observed process.
      const process = argv.join("\0");
      if (
        argv.includes(launch.id) ||
        launch.process === process ||
        (launch.process === null && (launch.foreground || !launch.started))
      ) {
        launch.process = process;
        if (launch.started && !launch.foreground) launch.announce();
        return true;
      }
      launch.foreground = false;
      return false;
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
