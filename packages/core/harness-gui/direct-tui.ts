import { err, ok, type Result } from "../../base/result.ts";
import type { AcpTerminal } from "../../protocol/acp/gui-session.ts";

export function exitTuiWithCtrlC(
  terminal: AcpTerminal,
  label: string,
): Promise<Result<void>> {
  if (terminal.state() === "shell") return Promise.resolve(ok(undefined));

  return new Promise((resolve) => {
    // An active turn uses the first press. Ctrl+C also leaves the shell open if
    // foreground detection lags behind the last press.
    const retries = [300, 600].map((ms) =>
      setTimeout(() => {
        if (terminal.state() !== "shell") terminal.type("\x03");
      }, ms),
    );
    const deadline = setTimeout(
      () =>
        finish(
          err({
            code: "unavailable",
            message: `${label} did not exit after Ctrl+C. Close it in the terminal and try again.`,
          }),
        ),
      4500,
    );
    const off = terminal.onForegroundExit(() => finish(ok(undefined)));
    function finish(result: Result<void>) {
      for (const retry of retries) clearTimeout(retry);
      clearTimeout(deadline);
      off();
      resolve(result);
    }
    terminal.type("\x03");
  });
}
