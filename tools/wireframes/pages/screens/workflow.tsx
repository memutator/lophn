import type { Area } from "../types.ts";
import { Home, Inputs, Invalid, NoCoordinator } from "./workflow/pages.tsx";

export const workflowArea: Area = {
  id: "workflow",
  title: "Workflow",
  summary:
    "project의 workflow 하나가 탭 하나다. workflow는 정의 폴더(workflow.yaml과 workflow.md)이고 run은 coordinator agent의 session 하나다. 탭은 시작 폼, run 목록, workflow.md를 보인다.",
  pages: [
    {
      id: "workflow-home",
      title: "Workflow",
      description:
        "workflow 화면이다. 머리에 이름과 [workflow.md]·[workflow.yaml] 열기, 새로 읽기가 있고 그 아래에 시작 칸(덧붙이는 말과 [Start]), run 목록, workflow.md 본문이 온다. run 줄을 펼치면 그 coordinator session과 자식 session을 탭으로 열 수 있다.",
      render: () => <Home />,
    },
    {
      id: "workflow-inputs",
      title: "Workflow · inputs form",
      description:
        "workflow.yaml이 inputs를 선언한 workflow다. 시작 칸에 선언한 입력 폼이 선다.",
      render: () => <Inputs />,
    },
    {
      id: "workflow-no-coordinator",
      title: "Workflow · no coordinator",
      description:
        "coordinator가 없어 시작하지 못하는 workflow다. 이유 한 줄과 workflow.md 본문이 보인다.",
      render: () => <NoCoordinator />,
    },
    {
      id: "workflow-tab-invalid",
      title: "Workflow · invalid declaration",
      description:
        "workflow.yaml을 읽지 못한 폴더다. 이유만 보이고 시작 칸과 run 목록이 없다.",
      render: () => <Invalid />,
    },
  ],
};
