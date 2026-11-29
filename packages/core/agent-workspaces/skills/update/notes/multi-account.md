# Accounts per session

Breaking: no
Areas: workflow, agent, project

A provider (Anthropic, OpenAI, …) can hold several accounts and keys, and so can
Claude Code and Codex when lophn starts them. Every session now keeps one
account for its whole life: the one it was opened with, or the one in use at
its first turn. Switching the account in use (`lophn provider use`,
`lophn harness account use`) changes only new sessions; open ones keep theirs,
so their prompt cache stays warm.

## What changed

- **Pick an account for a new session.** `lophn spawn` and `lophn agent run`
  take `--credential <id|label|email>` (provider account) and
  `--account <id|label|email|default>` (Claude Code or Codex account).
  `workflow.yaml` steps and participants take `credential` and
  `harness_account`; `@lophn/flow` 2.4.0 `agent()` takes the same two fields.
- **Agents may read and switch, never register.** `lophn provider list|use`
  and `lophn harness account list|use` work from an agent shell. Adding,
  renaming, signing in again and removing accounts stay with the person.
- **No silent fallback.** A session whose account was removed, signed out or
  is waiting for its usage limit stops its turn with that reason instead of
  moving to another account.

## How to adopt

Nothing is required. Offer it only where the person already runs workflows
that hit usage limits or should bill to a particular account: a workflow can
spread steps over accounts the person registered (a `credential` per
participant, or a flow that picks one per `agent()` call). lophn never rotates
accounts on its own; the policy belongs to the workflow.
