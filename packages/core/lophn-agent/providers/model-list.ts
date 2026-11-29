// provider가 알려 주는 model 목록을 읽어 `credential.reported_models`에 둔다. custom provider는 `GET {endpoint}/models`,
// 내장 provider와 구독 계정은 reported-models.ts가 정한 주소다. 읽는 때는 provider를 붙인 직후와 사람이 RefreshProviderModels를
// 부를 때다(쓰는 동안 주기적으로 다시 읽는 것은 oauth-refresh.ts). login.ts처럼 writer queue 앞의
// 처리기다: 발급자 network를 기다리는 동안 ledger transaction이 열려 있을 수 없다.
// 읽기가 실패하면 저장하지 않으므로 앞 목록이 그대로다. 연결 직후 읽기에 다시 읽기는 없다: runtime은 모든 host로
// 나갈 수 있어 새 주소도 바로 닿는다. 실패하면 사람의 refresh가 다시 읽는다. 요청은 ChatGPT 목록과 같은 발급자 요청 대기열로 나간다.
import { err, ok, type Result } from "../../../base/mod.ts";
import {
  activateProviderCredential,
  addProviderCredential,
  connectProvider,
  type ProviderRecord,
  recordProviderModels,
  refreshProviderModels,
  refreshProviderModelsInputSchema,
} from "../../../protocol/lophn-agent/mod.ts";
import type { AuthenticatedContext } from "../../../protocol/server/mod.ts";
import type { SecretStorePort } from "../../../protocol/secrets/secret-file.ts";
import type { CommandSuccess, Writer } from "../../storage/ledger/mod.ts";
import type { IssuerFetch } from "./issuer-http.ts";
import { endpointForCredential } from "./model.ts";
import { providerSecretName } from "./oauth-secrets.ts";
import {
  customModelsEndpoint,
  readProviderModels,
  readsModels,
} from "./reported-models.ts";

export type ProviderModelListDeps = {
  http: IssuerFetch;
  codexVersion?: string;
  secrets: Pick<SecretStorePort, "get">;
  readProvider(
    ctx: AuthenticatedContext,
    provider: string,
  ): Promise<Result<ProviderRecord | null>>;
  newKey(): string;
};

export function withProviderModelList(
  writer: Writer,
  deps: ProviderModelListDeps,
): Writer {
  const unavailable = (message: string) =>
    err({ code: "unavailable" as const, message });

  // credential마다 쓸 수 있는 model이 다르다(구독 계정의 허락 목록). 고르지 않으면 active의 목록이다.
  async function refresh(
    ctx: AuthenticatedContext,
    id: string,
    credentialId?: string,
  ): Promise<Result<{ provider: ProviderRecord }>> {
    const read = await deps.readProvider(ctx, id);
    if (!read.ok) return read;
    const found = read.value;
    if (found === null) {
      return err({ code: "not_found", message: "provider not found" });
    }
    const credential =
      credentialId === undefined
        ? found.credential
        : found.credentials.find((item) => item.id === credentialId);
    if (credential === undefined) {
      return err({ code: "not_found", message: "credential not found" });
    }
    const provider = {
      ...found,
      credential,
      endpoint: endpointForCredential(
        found.definition,
        found.endpoint,
        credential.kind,
      ),
    };
    const target = {
      ...provider,
      kind: provider.credential.kind,
      account: provider.credential.account,
    };
    if (!readsModels(target)) {
      return err({
        code: "invalid_input",
        message: "this provider does not report its model list",
      });
    }
    const custom = customModelsEndpoint(provider);
    let access: string | null = null;
    if (provider.credential.kind !== "none") {
      // custom provider의 key는 endpoint와 같은 origin으로만 간다. 내장 provider는 정의의 주소로만 간다.
      // 요청 header에만 두고 오류와 결과에는 싣지 않는다.
      if (
        custom !== null &&
        new URL(custom).origin !== new URL(provider.endpoint).origin
      ) {
        return unavailable("the model list address is not the endpoint");
      }
      const secretName =
        provider.credential.secret_ref?.name ??
        providerSecretName(provider.credential.id);
      const key = deps.secrets.get(secretName);
      if (!key.ok) return unavailable("the provider key is missing");
      access = key.value;
    }
    const roster = await readProviderModels(
      deps.http,
      target,
      access,
      deps.codexVersion,
    );
    if (roster === null) {
      return unavailable("could not read the model list");
    }
    // 기다리는 사이 revision이 바뀌었을 수 있어 저장 직전에 다시 읽는다.
    const latest = await deps.readProvider(ctx, id);
    if (!latest.ok) return latest;
    if (latest.value === null) {
      return err({ code: "not_found", message: "provider not found" });
    }
    const recorded = await writer.command(ctx, {
      command: recordProviderModels.name,
      input: {
        provider: id,
        credential: credential.id,
        models: roster.models,
        model_limits: roster.limits,
      },
      idempotency_key: deps.newKey(),
      compare: { revision: latest.value.revision },
      prepared: [],
    });
    if (!recorded.ok) return recorded;
    return ok(recorded.value.result as { provider: ProviderRecord });
  }

  return {
    ...writer,
    async command(ctx, envelope): Promise<Result<CommandSuccess>> {
      if (envelope.command === refreshProviderModels.name) {
        const parsed = refreshProviderModelsInputSchema.safeParse(
          envelope.input,
        );
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "refresh models input is wrong",
          });
        }
        const done = await refresh(ctx, parsed.data.provider);
        return done.ok
          ? ok({
              result: done.value,
              replayed: false,
              first_seq: null,
              last_seq: null,
            })
          : done;
      }
      const done = await writer.command(ctx, envelope);
      if (
        done.ok &&
        (envelope.command === connectProvider.name ||
          envelope.command === addProviderCredential.name ||
          envelope.command === activateProviderCredential.name)
      ) {
        const result = done.value.result as {
          provider: ProviderRecord;
          credential_id?: string;
        };
        const provider = result.provider;
        const credential =
          provider.credentials.find(
            (item) => item.id === result.credential_id,
          ) ?? provider.credential;
        // 연결·추가·전환 결과를 기다리게 하지 않고 뒤에서 읽는다. 구독 로그인 직후는 login.ts가 읽는다.
        const needsRefresh =
          envelope.command === activateProviderCredential.name
            ? credential.reported_models === null
            : credential.kind !== "oauth";
        if (
          needsRefresh &&
          readsModels({
            ...provider,
            kind: credential.kind,
            account: credential.account,
          })
        ) {
          void refresh(ctx, provider.id, credential.id).catch(() => {});
        }
      }
      return done;
    },
  };
}
