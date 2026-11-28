import type { Area } from "../types.ts";
import { SourceControlScene } from "./source-control/scene.tsx";

export const sourceControlArea: Area = {
  id: "source-control",
  title: "Source Control",
  summary:
    "project 창 오른쪽 sidebar의 Source Control 패널: 머리 줄 하나(브랜치, 동기화, ⋯), 커밋 칸, 바뀐 파일 묶음, Commits.",
  pages: [
    {
      id: "source-control-panel",
      title: "Source Control · changes",
      description:
        "staged와 바뀐 파일이 있고 push할 커밋이 2개인 저장소다. 머리 줄은 브랜치 이름과 ↑2, 오른쪽 끝에 Push 단추와 ⋯ menu 하나다. 커밋 칸 아래 오른쪽 끝에 [Commit]과 그 옆 menu가 한 덩어리로 선다. 추적하지 않는 파일은 Changes에 섞이지 않고 Untracked 묶음에 따로 서며 기본은 접혀 수만 보인다. 왼쪽은 sidebar 기본 폭(기본 접힘), 오른쪽은 넓힌 폭에 Untracked와 Commits를 펼친 모양이다.",
      render: () => <SourceControlScene show="dirty" />,
    },
    {
      id: "source-control-tree",
      title: "Source Control · tree view",
      description:
        "⋯ menu의 View as Tree를 고른 모양이다. 파일이 폴더 아래에 서고 폴더 줄도 hover하면 일괄 단추가 뜬다.",
      render: () => <SourceControlScene show="tree" />,
    },
    {
      id: "source-control-menu",
      title: "Source Control · actions menu",
      description:
        "머리 줄 ⋯ menu를 연 모양이다. Fetch·Pull·Push, Refresh와 보기 바꾸기, 일괄 stage·unstage·discard, Collapse All이 항목마다 아이콘과 같이 있다.",
      render: () => <SourceControlScene show="menu" />,
    },
    {
      id: "source-control-filter",
      title: "Source Control · filter",
      description:
        "머리 줄의 찾기 단추를 누른 모양이다. 브랜치 자리가 거르기 칸으로 바뀌고 오른쪽 끝은 닫기 하나다. Esc나 닫기가 거르기를 지운다.",
      render: () => <SourceControlScene show="filter" />,
    },
    {
      id: "source-control-clean",
      title: "Source Control · clean",
      description:
        "바뀐 것이 없는 저장소다. 동기화 단추는 Fetch이고 Changes 묶음에 안내 한 문장만 있다.",
      render: () => <SourceControlScene show="clean" />,
    },
    {
      id: "source-control-conflict",
      title: "Source Control · merge conflict",
      description:
        "merge가 충돌로 멈춘 모양이다. 색 띠 없이 상태 표시와 글 한 줄, 그 아래 오른쪽 끝에 [Abort Merge]와 [Ask agent to resolve]가 선다.",
      render: () => <SourceControlScene show="conflict" />,
    },
    {
      id: "source-control-worktree",
      title: "Source Control · worktree",
      description:
        "활성 탭이 lophn worktree에 있어 그 worktree를 보이는 모양이다. 브랜치 옆 꼬리표가 worktree임을 알리고 ×가 맨 위 폴더로 돌아간다. upstream이 없어 동기화 단추는 Publish Branch다.",
      render: () => <SourceControlScene show="worktree" />,
    },
    {
      id: "source-control-read-only",
      title: "Source Control · read-only",
      description:
        "다른 컴퓨터의 project이고 쓰기 허락이 없는 모양이다. 안내 한 줄이 서고 커밋 칸과 쓰기 단추가 없다.",
      render: () => <SourceControlScene show="readOnly" />,
    },
    {
      id: "source-control-not-git",
      title: "Source Control · not a repository",
      description:
        "맨 위 폴더가 Git 저장소가 아닐 때다. 머리 줄은 panel 이름과 Refresh 하나이고 본문은 안내 한 문장이다.",
      render: () => <SourceControlScene show="notGit" />,
    },
  ],
};
