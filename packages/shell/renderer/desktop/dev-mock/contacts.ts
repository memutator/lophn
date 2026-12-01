import {
  type ContactDirectory,
  contactsChange,
  contactsRead,
  contactWorkspaceKey,
} from "../../../../protocol/lophn-agent/contacts.ts";
import { lophnIdOf } from "../../../../protocol/lophn-agent/workspaces.ts";
import {
  APP_ID,
  APP_NAME,
  BUDGET_REVIEWER_ID,
  EXPERIMENT_PLANNER_ID,
  PROJECT_ID,
  PROJECT_NAME,
} from "../../workspace/agents/fake-data.ts";
import { fakeAnswer } from "../connection/events/fake-source.ts";

export function fakeContactAnswers() {
  const project = { kind: "project", id: PROJECT_ID } as const;
  const app = { kind: "app", id: APP_ID } as const;
  const directory: ContactDirectory = {
    book: {
      [PROJECT_ID]: [
        { agent: BUDGET_REVIEWER_ID, note: "Ask about spending trends." },
      ],
    },
    workspaces: [
      { workspace: null, name: "Home", address: { home: true } },
      {
        workspace: project,
        name: PROJECT_NAME,
        address: { project: "phroner" },
      },
      { workspace: app, name: APP_NAME, address: { app: "budget-tracker" } },
    ],
    targets: [
      {
        workspace: null,
        agent: lophnIdOf(null),
        name: "lophn",
        handle: "lophn",
      },
      {
        workspace: project,
        agent: EXPERIMENT_PLANNER_ID,
        name: "Experiment planner",
        handle: "experiment-planner",
      },
      {
        workspace: app,
        agent: BUDGET_REVIEWER_ID,
        name: "Budget reviewer",
        handle: "budget-reviewer",
      },
      { workspace: app, agent: lophnIdOf(app), name: "lophn", handle: "lophn" },
    ],
  };
  return [
    fakeAnswer(contactsRead, () => directory),
    fakeAnswer(contactsChange, ({ workspace, change }) => {
      const key = contactWorkspaceKey(workspace);
      const contacts = new Map(
        (directory.book[key] ?? []).map((one) => [one.agent, one]),
      );
      if (change.kind === "import") {
        for (const agent of change.agents) {
          if (!contacts.has(agent)) contacts.set(agent, { agent });
        }
      } else if (change.kind === "remove") {
        contacts.delete(change.agent);
      } else {
        const { kind: _kind, ...entry } = change;
        contacts.set(entry.agent, entry);
      }
      directory.book = { ...directory.book, [key]: [...contacts.values()] };
      return { book: directory.book };
    }),
  ];
}
