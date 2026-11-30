// app.delete의 조립. 쓰기 앞 처리기는 tx 앞의 검사(preview 멈춤, 살아 있는 process)만 한다. 앱을 가리키는 기록은 object graph가
// 선언대로 한 Tx에서 지우고(`apps/objects.ts`와 각 module의 `objects.ts`), 이 파일은 commit 뒤 정리(workspace와 agent 정의의 skill 배포,
// 앱 폴더와 안 쓰는 bundle file)를 `ctx.objects`에 등록한다. 설정과 shell 쪽 신호(`ObjectRemoved`)도 graph가 낸다.
// ledger를 먼저 지우므로 파일 정리 중에 끊겨도 설치된 척하는 앱은 없다. 남은 폴더는 이름 없는 고아일 뿐이다.
import { chmod, readdir, rm } from "node:fs/promises";
import { err, ok } from "../../../../base/mod.ts";
import { appDelete } from "../../../../protocol/apps/mod.ts";
import {
  appFolder,
  bundleFileStore,
} from "../../../../protocol/apps/app-storage.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import { sweepBundleFiles } from "../../../apps/releases/bundle/share.ts";
import type { WiringFactory } from "./context.ts";
import { createSkillDeployments } from "./skill-deploy.ts";

// 읽기 전용 폴더가 있어도 지워진다. 실패하면 던진다(남은 폴더는 다시 지울 수 있는 고아다).
async function removeFolder(path: string): Promise<void> {
  async function open(directory: string): Promise<void> {
    await chmod(directory, 0o755).catch(() => undefined);
    for (const entry of await readdir(directory, {
      withFileTypes: true,
    }).catch(() => [])) {
      if (entry.isDirectory()) await open(`${directory}/${entry.name}`);
    }
  }
  try {
    await rm(path, { recursive: true, force: true });
  } catch {
    await open(path);
    await rm(path, { recursive: true, force: true });
  }
}

export const appsDeleteWiring: WiringFactory = () => ({
  name: "apps-delete",
  build(ctx) {
    const log = (event: string, message: unknown) =>
      ctx.telemetry.logger.error({
        component: "apps-delete",
        event,
        fields: { message: String(message) },
      });

    // 앱이 보관된 상태로 쓰던 preview process를 먼저 멈춘다. commit 뒤에는 앱을 찾을 수 없어 권한 검사가 거절한다.
    async function stopPreview(
      auth: AuthenticatedContext,
      app: string,
    ): Promise<void> {
      try {
        const facts = await ctx.appsControl.facts.app(app);
        if (!facts.ok || facts.value?.status !== "archived") return;
        const current = await ctx.appsControl.previews.current(app);
        if (!current.ok || current.value === null) return;
        await ctx.appsControl.previews.stop(auth, {
          app,
          process_nonce: current.value.process_nonce,
        } as never);
      } catch (thrown) {
        log("preview_not_stopped", thrown);
      }
    }

    // 지금 이 앱의 process가 살아 있는가(멈추는 중 포함). ledger의 마지막 AppStarted는 core가 꺼질 때 남은 옛 사실일 수 있어
    // 보지 않는다. supervisor에 닿지 못하면 자식도 없다(core가 끊기면 자식은 끝난다).
    async function aliveNow(app: string): Promise<boolean> {
      const facts = await ctx.appsControl.facts.app(app);
      if (!facts.ok || facts.value?.status !== "archived") return false;
      const observed = await ctx.appsControl.client.observe(app);
      return (
        observed.ok &&
        observed.value !== null &&
        observed.value.process_nonce !== ""
      );
    }

    // commit 뒤 정리다(지운 object마다 graph가 이 순서로 돈다. 실패는 log를 남기고 process 안에서 다시 한다).
    // 그 앱(id)의 skill 배포를 workspace의 `extensions.json`과 agent 정의에서 거둔다(전역과 harness의 설정은 설정 참조가 거둔다).
    // 지울 때만이다. 보관은 기록을 두어 되살리면 다시 닿는다. 못 거둔 자리는 다시 하고, 기록은 id로 앱을 가리키므로 남은 것은 아무 앱에도 닿지 않는다.
    const deployments = createSkillDeployments(ctx);
    ctx.objects.cleanup({
      kind: "app",
      name: "apps.skill-deployments",
      on: "removed",
      async run(id) {
        const { failed } = await deployments.stripFiles(id);
        return failed.length === 0
          ? ok(undefined)
          : err({
              code: "unavailable",
              message: `deployments of ${id} left in ${failed.join("; ")}`,
            });
      },
      async preview(id) {
        const count = await deployments.countFiles(id);
        return count > 0
          ? {
              label: "skill deployments in workspaces and agent definitions",
              count,
            }
          : null;
      },
    });
    // 폴더를 지운 뒤에 sweep해야 안 쓰는 bundle file의 hard link 수가 준다. 폴더가 안 지워져도 sweep은 한다.
    ctx.objects.cleanup({
      kind: "app",
      name: "apps.folder",
      on: "removed",
      async run(id) {
        let failure: unknown;
        try {
          await removeFolder(appFolder(ctx.root.path, id));
        } catch (thrown) {
          failure = thrown;
        }
        await sweepBundleFiles(bundleFileStore(ctx.root.path));
        return failure === undefined
          ? ok(undefined)
          : err({ code: "unavailable", message: String(failure) });
      },
    });

    return ok({
      writer: (inner) => ({
        ...inner,
        async command(auth, envelope) {
          if (envelope.command !== appDelete.name) {
            return await inner.command(auth, envelope);
          }
          const target = (envelope.input as { app?: unknown } | undefined)?.app;
          if (typeof target === "string") {
            await stopPreview(auth, target);
            if (await aliveNow(target)) {
              return err({
                code: "unavailable",
                message: "the app process is still stopping; try again shortly",
              });
            }
          }
          return await inner.command(auth, envelope);
        },
      }),
    });
  },
});
