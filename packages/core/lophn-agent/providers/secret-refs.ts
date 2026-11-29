// provider endpoint가 credential을 받을 수 있는 고정 목적지.
import type { Sql } from "../../../protocol/server/mod.ts";
import {
  type ProviderCredential,
  providerDefinitionSchema,
} from "../../../protocol/lophn-agent/mod.ts";
import { endpointForCredential } from "./model.ts";

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
import {
  type SecretDestination,
  secretDestinationOf,
} from "../../../protocol/secrets/mod.ts";

// 파일 secret 부착이 대조하는 목적지. 이름이 `provider_credentials.secret_name`인 회수되지 않은
// credential의 endpoint origin 하나다. active가 아니어도 된다: session이 고정한 credential을 쓴다. endpoint는 그 credential의
// kind로 정한다(ChatGPT 구독은 Codex backend, API key는 api.openai.com). 모르는 이름·못 만드는 endpoint·revoked는 빈 목록이다.
export function providerSecretDestinations(
  sql: Pick<Sql, "all">,
  name: string,
): SecretDestination[] {
  let rows: Record<string, unknown>[];
  try {
    rows = sql.all(
      `select p.endpoint, p.definition, c.kind
         from provider_credentials c join providers p on p.id = c.provider
        where c.secret_name = ? and c.state != 'revoked'`,
      [name],
    );
  } catch {
    return [];
  }
  const found: SecretDestination[] = [];
  for (const row of rows) {
    const definition = providerDefinitionSchema.safeParse(
      parseJson(String(row["definition"])),
    );
    const endpoint = definition.success
      ? endpointForCredential(
          definition.data,
          String(row["endpoint"]),
          row["kind"] as ProviderCredential["kind"],
        )
      : String(row["endpoint"]);
    const destination = secretDestinationOf(endpoint);
    if (destination !== undefined) found.push(destination);
  }
  return found;
}
