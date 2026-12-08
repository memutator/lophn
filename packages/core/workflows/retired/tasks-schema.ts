import type { SchemaStep } from "../../../protocol/server/mod.ts";

// workflow run을 task(일 한 번) 목록으로 바꾼다. workflow_checkpoints를 workflow_tasks로 다시 짜고, 옛 YAML instance는
// handed 줄 하나가 task 하나다. key는 `<step>#<n>`(n은 1부터)이라 step 이름과 겹치지 않는다. 옛 YAML checkpoint의 key
// (step, step#2, ...)를 old_key로 두고 그 행의 상태·결과를 그대로 잇는다.
// - 맡은 쪽(assignee)은 넘긴 때의 참가자다: 그 전 마지막 set_participant, 바꾼 적이 없으면 지금 참가자. 처음 바꾸기 전의 참가자는
//   남아 있지 않아 그 session의 agent(id)로 적는다. set_participant로 바꾼 뒤의 일도 실제로 한 agent로 남는다.
//   옛 task는 override가 아니다(by로 고른 일이 없었다). 그래서 새 task가 옛 task의 agent를 이어받지 않는다.
// - after는 그 task를 넘긴 report가 끝낸 task다(cause report). 시작·hand_now·retry로 넘긴 task는 비어 있다.
// - 다시 넘기지 못한 not_handed는 failed task다(뒤에 같은 step이 넘겨졌으면 그 task의 줄이다).
// - 끝난(ended·stopped) instance의 열린 task는 cancelled, 도는 instance의 step_stalled 뒤 이어지지 않은 task는 interrupted다.
// - 기다리다 버려진 report(옛 추론 합류)를 위해 task를 만들지 않는다. 그 report 줄의 next가 시작하지 않은 대상으로 남는다.
// 줄에는 task key를 적고(trigger를 잠시 내린다) report의 next·next_steps를 next 배열 하나로, 없어진 edit op를 새 op로 옮긴다.
// instance의 current_step·human_turn·active_steps_json은 task에서 계산하므로 지운다.
// 낸 step 목록의 맨 끝에 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤 wiring(worktrees)의 schemaStepsAfterTeams 끝에서 잇는다.
export const WORKFLOW_TASKS_SCHEMA_STEP: SchemaStep = {
  id: "workflows.tasks",
  sql: `
    CREATE TABLE workflow_tasks (
      instance TEXT NOT NULL REFERENCES workflow_instances(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      seq INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('step','agent','human','workflow','tool')),
      step TEXT,
      assignee TEXT CHECK (assignee IS NULL OR json_valid(assignee)),
      after_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(after_json)),
      wait TEXT NOT NULL DEFAULT 'all' CHECK (wait IN ('all','any')),
      state TEXT NOT NULL CHECK (state IN ('pending','started','completed','failed','interrupted','cancelled')),
      handle_ref TEXT,
      input TEXT,
      output_json TEXT CHECK (output_json IS NULL OR json_valid(output_json)),
      error_json TEXT CHECK (error_json IS NULL OR json_valid(error_json)),
      added_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      PRIMARY KEY (instance, key)
    ) STRICT;
    CREATE INDEX workflow_tasks_handle ON workflow_tasks(handle_ref) WHERE handle_ref IS NOT NULL;

    CREATE TABLE workflow_task_moves (
      instance TEXT NOT NULL,
      seq INTEGER NOT NULL,
      step TEXT NOT NULL,
      key TEXT NOT NULL,
      old_key TEXT NOT NULL,
      handed INTEGER NOT NULL,
      PRIMARY KEY (instance, seq)
    ) STRICT;

    INSERT INTO workflow_task_moves (instance, seq, step, key, old_key, handed)
    SELECT instance, seq, step, step || '#' || n, CASE WHEN n = 1 THEN step ELSE step || '#' || n END, 1
    FROM (
      SELECT l.instance, l.seq, l.step,
        ROW_NUMBER() OVER (PARTITION BY l.instance, l.step ORDER BY l.seq) AS n
      FROM workflow_lines l JOIN workflow_instances i ON i.id = l.instance
      WHERE l.kind = 'handed' AND i.code_snapshot IS NULL
        AND EXISTS (SELECT 1 FROM workflow_lines s
                    WHERE s.instance = l.instance AND s.kind = 'started' AND s.step IS NOT NULL)
    );

    INSERT INTO workflow_task_moves (instance, seq, step, key, old_key, handed)
    SELECT instance, seq, step, step || '#' || (base + n), step || '#' || (base + n), 0
    FROM (
      SELECT l.instance, l.seq, l.step,
        (SELECT count(*) FROM workflow_task_moves m WHERE m.instance = l.instance AND m.step = l.step) AS base,
        ROW_NUMBER() OVER (PARTITION BY l.instance, l.step ORDER BY l.seq) AS n
      FROM workflow_lines l JOIN workflow_instances i ON i.id = l.instance
      WHERE l.kind = 'not_handed' AND i.code_snapshot IS NULL
        AND EXISTS (SELECT 1 FROM workflow_lines s
                    WHERE s.instance = l.instance AND s.kind = 'started' AND s.step IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM workflow_lines h
                        WHERE h.instance = l.instance AND h.kind = 'handed' AND h.step = l.step AND h.seq > l.seq)
    );

    INSERT INTO workflow_tasks (instance, key, seq, kind, step, assignee, after_json, wait, state,
      handle_ref, input, output_json, error_json, added_at, started_at, finished_at)
    SELECT m.instance, m.key, m.seq,
      coalesce(c.kind, CASE WHEN m.handed = 1 AND (h.data ->> '$.human_turn') THEN 'human' ELSE 'agent' END),
      m.step,
      CASE WHEN m.handed = 0 THEN NULL ELSE json_object(
        'role', h.data ->> '$.participant',
        'participant', json(CASE
          WHEN sw.data IS NOT NULL THEN sw.data -> '$.detail.participant'
          WHEN NOT EXISTS (SELECT 1 FROM workflow_lines e
                           WHERE e.instance = m.instance AND e.kind = 'edit'
                             AND (e.data ->> '$.op') = 'set_participant'
                             AND (e.data ->> '$.detail.key') = (h.data ->> '$.participant'))
            AND json_type(i.participants, '$."' || (h.data ->> '$.participant') || '".agent') = 'text'
            THEN json_extract(i.participants, '$."' || (h.data ->> '$.participant') || '"')
          WHEN s.agent IS NOT NULL THEN json_object('agent', s.agent)
          ELSE json_object('agent', h.data ->> '$.participant') END),
        'human', json(CASE WHEN (h.data ->> '$.human_turn') THEN 'true' ELSE 'false' END),
        'override', json('false')) END,
      CASE WHEN m.handed = 1 AND (h.data ->> '$.cause') = 'report' THEN coalesce((
        SELECT json_array(p.key) FROM workflow_task_moves p
        WHERE p.instance = m.instance AND p.handed = 1 AND p.seq < m.seq
          AND p.step = (SELECT r.step FROM workflow_lines r
                        WHERE r.instance = m.instance AND r.kind = 'report' AND r.seq < m.seq
                        ORDER BY r.seq DESC LIMIT 1)
          AND p.seq < (SELECT r.seq FROM workflow_lines r
                       WHERE r.instance = m.instance AND r.kind = 'report' AND r.seq < m.seq
                       ORDER BY r.seq DESC LIMIT 1)
        ORDER BY p.seq DESC LIMIT 1), '[]') ELSE '[]' END,
      'all',
      CASE
        WHEN m.handed = 0 THEN 'failed'
        WHEN c.state = 'interrupted' AND (c.error_json ->> '$.reason') = 'cancelled' THEN 'cancelled'
        WHEN c.state IS NOT NULL THEN c.state
        WHEN f.seq IS NOT NULL THEN 'completed'
        ELSE 'started' END,
      CASE WHEN m.handed = 0 THEN NULL
        ELSE coalesce(c.handle_ref, h.data ->> '$.receiver', h.data ->> '$.remote.call') END,
      CASE WHEN m.handed = 1 AND (h.data ->> '$.cause') = 'edit' THEN (
        SELECT e.data ->> '$.detail.text' FROM workflow_lines e
        WHERE e.instance = m.instance AND e.kind = 'edit' AND e.seq < m.seq
          AND (e.data ->> '$.op') IN ('hand_now', 'insert_steps')
        ORDER BY e.seq DESC LIMIT 1) END,
      coalesce(c.output_json, CASE WHEN f.seq IS NOT NULL THEN json_object('summary', f.body) END),
      CASE WHEN m.handed = 0
        THEN json_object('reason', 'unavailable', 'message', coalesce(h.data ->> '$.message', 'the step was not handed'))
        ELSE c.error_json END,
      h.at,
      CASE WHEN m.handed = 0 THEN NULL ELSE coalesce(c.started_at, h.at) END,
      coalesce(c.finished_at, f.at)
    FROM workflow_task_moves m
    JOIN workflow_lines h ON h.instance = m.instance AND h.seq = m.seq
    JOIN workflow_instances i ON i.id = m.instance
    LEFT JOIN workflow_checkpoints c ON c.instance = m.instance AND c.key = m.old_key AND m.handed = 1
    LEFT JOIN sessions s ON s.id = (h.data ->> '$.receiver')
    LEFT JOIN workflow_lines sw ON sw.instance = m.instance AND sw.seq = (
      SELECT e.seq FROM workflow_lines e
      WHERE e.instance = m.instance AND e.kind = 'edit' AND e.seq < m.seq
        AND (e.data ->> '$.op') = 'set_participant'
        AND (e.data ->> '$.detail.key') = (h.data ->> '$.participant')
        AND json_type(e.data, '$.detail.participant.agent') = 'text'
      ORDER BY e.seq DESC LIMIT 1)
    LEFT JOIN workflow_lines f ON c.key IS NULL AND m.handed = 1 AND f.seq = (
      SELECT r.seq FROM workflow_lines r
      WHERE r.instance = m.instance AND r.kind = 'report' AND r.step = m.step AND r.seq > m.seq
        AND (json_type(r.data, '$.next') = 'text' OR json_type(r.data, '$.next_steps') = 'array')
        AND r.seq < coalesce((SELECT min(n.seq) FROM workflow_task_moves n
                              WHERE n.instance = m.instance AND n.step = m.step AND n.seq > m.seq), 9e18)
      ORDER BY r.seq LIMIT 1) AND f.instance = m.instance;

    INSERT INTO workflow_tasks (instance, key, seq, kind, step, assignee, after_json, wait, state,
      handle_ref, input, output_json, error_json, added_at, started_at, finished_at)
    SELECT c.instance, c.key, c.rowid, c.kind, NULL,
      CASE WHEN s.agent IS NULL THEN NULL ELSE json_object(
        'role', s.agent,
        'participant', json_object('agent', s.agent),
        'human', json(CASE WHEN c.kind = 'human' THEN 'true' ELSE 'false' END),
        'override', json('false')) END,
      '[]', 'all',
      CASE WHEN c.state = 'interrupted' AND (c.error_json ->> '$.reason') = 'cancelled' THEN 'cancelled' ELSE c.state END,
      c.handle_ref, NULL, c.output_json, c.error_json, c.started_at, c.started_at, c.finished_at
    FROM workflow_checkpoints c
    LEFT JOIN sessions s ON s.id = c.handle_ref
    WHERE NOT EXISTS (SELECT 1 FROM workflow_task_moves m WHERE m.instance = c.instance);

    UPDATE workflow_tasks SET state = 'interrupted', error_json = json_object(
      'reason', 'stalled',
      'message', coalesce((SELECT l.data ->> '$.message' FROM workflow_lines l
        WHERE l.instance = workflow_tasks.instance AND l.kind = 'step_stalled' AND l.step = workflow_tasks.step
          AND (l.data ->> '$.session') = workflow_tasks.handle_ref
        ORDER BY l.seq DESC LIMIT 1), 'the turn ended without a report'))
    WHERE state = 'started' AND step IS NOT NULL
      AND instance IN (SELECT id FROM workflow_instances WHERE state = 'running')
      AND EXISTS (SELECT 1 FROM workflow_lines l
        WHERE l.instance = workflow_tasks.instance AND l.kind = 'step_stalled' AND l.step = workflow_tasks.step
          AND (l.data ->> '$.session') = workflow_tasks.handle_ref AND l.seq >= workflow_tasks.seq
          AND NOT EXISTS (SELECT 1 FROM workflow_lines r
            WHERE r.instance = l.instance AND r.kind = 'retried' AND r.step = l.step AND r.seq > l.seq));

    UPDATE workflow_tasks SET state = 'cancelled',
      finished_at = coalesce(finished_at, (SELECT i.finished_at FROM workflow_instances i WHERE i.id = workflow_tasks.instance))
    WHERE state IN ('pending', 'started', 'failed', 'interrupted')
      AND instance IN (SELECT id FROM workflow_instances WHERE state <> 'running');

    DROP TRIGGER workflow_lines_keep;

    UPDATE workflow_lines SET data = json_set(data, '$.task', (
      SELECT m.key FROM workflow_task_moves m
      WHERE m.instance = workflow_lines.instance AND m.seq = workflow_lines.seq))
    WHERE kind = 'handed' AND EXISTS (SELECT 1 FROM workflow_task_moves m
      WHERE m.instance = workflow_lines.instance AND m.seq = workflow_lines.seq);

    UPDATE workflow_lines SET data = json_set(data, '$.task', coalesce((
      SELECT t.key FROM workflow_tasks t
      WHERE t.instance = workflow_lines.instance AND t.handle_ref = (workflow_lines.data ->> '$.receiver')
        AND t.started_at <= workflow_lines.at
      ORDER BY t.seq DESC LIMIT 1), workflow_lines.step))
    WHERE kind = 'handed' AND json_type(data, '$.task') IS NULL;

    UPDATE workflow_lines SET data = json_set(data, '$.task', coalesce(
      (SELECT m.key FROM workflow_task_moves m
       WHERE m.instance = workflow_lines.instance AND m.seq = workflow_lines.seq),
      (SELECT m.key FROM workflow_task_moves m
       WHERE m.instance = workflow_lines.instance AND m.step = workflow_lines.step AND m.handed = 1
         AND m.seq > workflow_lines.seq ORDER BY m.seq LIMIT 1),
      workflow_lines.step))
    WHERE kind = 'not_handed';

    UPDATE workflow_lines SET data = json_set(json_remove(data, '$.next_steps'),
      '$.next', CASE
        WHEN json_type(data, '$.next_steps') = 'array' THEN json(data -> '$.next_steps')
        WHEN json_type(data, '$.next') = 'text' THEN json_array(data ->> '$.next')
        ELSE json('[]') END,
      '$.task', (SELECT m.key FROM workflow_task_moves m
        WHERE m.instance = workflow_lines.instance AND m.step = workflow_lines.step AND m.handed = 1
          AND m.seq < workflow_lines.seq ORDER BY m.seq DESC LIMIT 1))
    WHERE kind = 'report';

    UPDATE workflow_lines SET data = json_set(coalesce(data, '{}'), '$.task', (
      SELECT m.key FROM workflow_task_moves m
      WHERE m.instance = workflow_lines.instance AND m.step = workflow_lines.step AND m.handed = 1
        AND m.seq < workflow_lines.seq ORDER BY m.seq DESC LIMIT 1))
    WHERE kind IN ('step_stalled', 'retried', 'lophn_restarted');

    UPDATE workflow_lines SET data = json_set(data,
      '$.op', CASE data ->> '$.op'
        WHEN 'add_step' THEN 'add_task'
        WHEN 'insert_steps' THEN 'add_task'
        WHEN 'hand_now' THEN 'add_task'
        WHEN 'end' THEN 'cancel_task'
        ELSE data ->> '$.op' END,
      '$.task', CASE WHEN (data ->> '$.op') IN ('hand_now', 'insert_steps') THEN (
        SELECT m.key FROM workflow_task_moves m
        JOIN workflow_lines h ON h.instance = m.instance AND h.seq = m.seq
        WHERE m.instance = workflow_lines.instance AND m.seq > workflow_lines.seq
          AND (h.data ->> '$.cause') = 'edit'
        ORDER BY m.seq LIMIT 1) END)
    WHERE kind = 'edit';

    CREATE TRIGGER workflow_lines_keep BEFORE UPDATE ON workflow_lines
    BEGIN SELECT RAISE(ABORT, 'a workflow line does not change'); END;

    DROP TABLE workflow_task_moves;
    DROP TABLE workflow_checkpoints;
    ALTER TABLE workflow_instances DROP COLUMN current_step;
    ALTER TABLE workflow_instances DROP COLUMN human_turn;
    ALTER TABLE workflow_instances DROP COLUMN active_steps_json;
  `,
};
