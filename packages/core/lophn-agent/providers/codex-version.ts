import { type Clock, compareVersions } from "../../../base/mod.ts";
import { type IssuerFetch, recordOf } from "./issuer-http.ts";

export const CODEX_CLIENT_VERSION_KEY = "LOPHN_CODEX_CLIENT_VERSION";
export const CODEX_CLIENT_FLOOR = "0.172.0";

const REGISTRY_URL = "https://registry.npmjs.org/@openai/codex/latest";
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

export function codexClientVersion(value: unknown): string | undefined {
  return typeof value === "string" && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value)
    ? value
    : undefined;
}

function cachedVersion(
  read: () => string,
): { version: string; checkedAt: number } | undefined {
  try {
    const data = JSON.parse(read());
    const version = codexClientVersion(data?.version);
    return version !== undefined && Number.isSafeInteger(data?.checkedAt)
      ? { version, checkedAt: data.checkedAt }
      : undefined;
  } catch {
    return undefined;
  }
}

// core 기동 때 정한 판은 child가 다시 떠도 그대로다. 목록과 실제 호출에 다른 판을 보내지 않는다.
export function chooseCodexClientVersion(input: {
  override?: string;
  clock: Pick<Clock, "nowMs">;
  readCache(): string;
  writeCache(text: string): Promise<void>;
  refreshEnabled: boolean;
}) {
  const override = codexClientVersion(input.override);
  const cached =
    override === undefined ? cachedVersion(input.readCache) : undefined;
  const version =
    override ??
    (cached !== undefined &&
    compareVersions(cached.version, CODEX_CLIENT_FLOOR) > 0
      ? cached.version
      : CODEX_CLIENT_FLOOR);
  return {
    version,
    async refreshForNextStart(http: IssuerFetch): Promise<void> {
      if (override !== undefined || !input.refreshEnabled) return;
      const now = input.clock.nowMs();
      if (
        cached !== undefined &&
        cached.checkedAt <= now &&
        now - cached.checkedAt < MAX_AGE_MS
      )
        return;
      try {
        const response = await http(REGISTRY_URL, {
          method: "GET",
          headers: { accept: "application/json" },
        });
        if (!response.ok) return;
        const latest = codexClientVersion(
          recordOf(await response.json())?.["version"],
        );
        if (latest !== undefined) {
          await input.writeCache(
            JSON.stringify({ version: latest, checkedAt: input.clock.nowMs() }),
          );
        }
      } catch {
        // 오프라인이어도 다음 기동에서 마지막 정상 cache나 내장 판으로 쓸 수 있다.
      }
    },
  };
}
