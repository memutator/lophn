# ap-harness-skills

harness 등록의 `skill_dir` 한 칸을 scope(user·project)와 계정을 아는 skill 칸으로 바꾸고 25개 harness의 값을 조사대로 채운다. 내장 skill `deploy-skill`에 harness별 규격 md를 둔다.

- 단위: ap (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/coding-agent/{harness-adapter.ts,registry.ts,harnesses.ts,harness-home.ts}`
  - `packages/core/harness-registry/**`
  - `packages/protocol/plugins/{declaration.ts,declaration_test.ts,contract.lock.json}`, `packages/core/plugins/harness/bridge_test.ts`, `tests/support/plugins/**`의 plugin.json(skill 칸이 있으면)
  - `packages/coding-agent/harnesses/{install.ts,detect.ts,install_test.ts}`, `packages/coding-agent/local/{harness-run.ts,harness-run_test.ts}` (새 칸으로 옮기기만. 동작은 지금과 같게: user scope·기본 계정)
  - `packages/core/agent-workspaces/skills/{deploy-skill/**,write-plugin/**}`, `packages/core/agent-workspaces/skills/migrate-sdk/plugin-*.md`
  - `project-docs/architecture/{coding-agent.md,plugin.md}` (harness 등록 칸 부분)
- 읽을 것:
  - 계획: `project-docs/plan/agent-protocol/README.md`(정한 것 6·7), `harness-skills.md`(25개 harness 조사, 이 폴더), `code-facts.md`의 "C."의 "Harness registry"·"Per-harness md"
  - roadmap: `agent-protocol-skills.md`(정한 것 (사람) 2·3, 기술 4·5)
  - architecture: `coding-agent.md`(사람 터미널의 coding agent 연결, 지키는 것 13~17), `plugin.md`(harness 붙이기)
  - skill: `sdk-note`(plugin 계약 판)
- 계약:
  - 내놓는 것: harness 등록의 새 skill 칸. `ap-skill-deploy`가 이것으로 사본 자리를 푼다. 꼴(정한 것): `skills: { user: string; project: string | null; account_home: string | null } | null`. `user`는 사람 home 기준 상대 path(지금 `skill_dir`과 같은 뜻), `project`는 project 폴더 기준 상대 path, `account_home`은 그 harness가 home을 옮기는 env 이름(예: `CLAUDE_CONFIG_DIR`)이고 `user` path가 그 home을 따라가면 둔다(따라가지 않으면 null). 쓰는 폴더는 그 harness 고유 폴더다(계획 정한 것 7). 다르게 가야 하면 보고의 "계약 바꾸기 요청"에 적고 lead에게 묻는다.

## 할 일

1. `HarnessAdapter.skill_dir`을 위 `skills` 칸으로 바꾸고 25개 항목을 `harness-skills.md` 표로 채운다. 고유 폴더를 쓴다(예: Codex의 user는 `$CODEX_HOME/skills`가 지원 중단 예정이라 `.agents/skills`를 쓰되, 계정을 따라가지 않으므로 `account_home: null`. 이런 판단마다 harness별 md에 근거를 적는다). 조사에서 확인 못 한 칸(UNCONFIRMED)은 이 컴퓨터에 깔린 CLI로 읽기만 해서 확인할 수 있으면 확인하고, 못 하면 null로 두고 md에 적는다. CLI를 실제 model로 돌리지 않는다.
2. `harness-registry/paths.ts`(`pathOutsideHome`)와 plugin 선언 schema(`declaration.ts:187` `harnessTerminalSchema.skill_dir`)를 새 칸으로. plugin 계약 큰 판(`PLUGIN_CONTRACT_VERSION`), `contract.lock.json`, `plugin-<x.y.z>.md` 메모, `write-plugin/harness.md`(29, 49).
3. `install.ts`·`harness-run.ts`·`detect.ts`의 `skill_dir` 쓰기를 `skills.user`로 옮긴다. 이 task에서는 동작을 넓히지 않는다(project·계정 배포는 `ap-skill-deploy`).
4. `deploy-skill/harnesses/<harness id>.md` 25개: 그 harness가 skill을 어떤 꼴로 받는지, 이름·설명 제약, 부속 file, 새 skill을 알아보는 때, 지원하지 않는 scope·계정, 같이 읽는 남의 폴더(겹쳐 보일 수 있는 것), 주의(예: Prime Agent는 user skill 안의 Python을 실행한다). 경로는 적지 않는다(harness 등록이 원천, roadmap 기술 4). `tools/check-skills.ts`의 크기 한도 안.
5. `deploy-skill/SKILL.md`: harness 배포를 설명하는 절이 harness별 md를 가리키게 고친다. 배포 명령 자체의 바뀜(`--to` 꼴)은 `ap-skill-deploy`가 쓰므로 여기서는 손대지 않는다. 내장 skill만 바뀐 지침은 메모를 쓰지 않고 Instruction diff를 보고의 "넘길 줄"에 남긴다(계획 README).

## 끝남

- `npm run check:full`이 통과한다.
- 위험 test: "plugin harness가 home 밖이나 절대 path를 skill 칸에 쓰면 그 harness가 서지 않는다"(지금 `pathOutsideHome` test를 새 칸으로)
- 남지 않음: `grep -rn "skill_dir" packages tools tests`가 0줄이다.

## 보고

brief-template "보고" 꼴. 특히: 확정한 칸 모양, 25개 값 표(user, project, account_home), null로 둔 것과 이유, plugin 계약 판, 넘길 줄.
