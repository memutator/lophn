# Screens in the conversation

Breaking: no
Areas: agent, conversation

An agent can now show a small screen (an A2UI v1.0 surface) inside the
conversation instead of a long text answer, and the person answers on that
screen. The screen is built from lophn kit components; the values the person
picks come back to the agent as the next human message.

## What changed

- **Show and update a surface.** `lophn ui show --input '<json>'` posts an
  A2UI `createSurface` message list; `lophn ui update <surface_id> --input
  '<json>'` posts a new revision (components or data). A lophn agent calls it
  through its `lophn` tool; a coding agent in a chat tab runs the binary and
  may also use `--input-file`. The component list and its rules are in the
  workspace prompt and in the `lophn-agent` skill.
- **Components.** The A2UI basic 18 (Row, Column, List, Card, Tabs, Modal,
  Divider, Text, Image, Icon, Video, AudioPlayer, Button, TextField, CheckBox,
  ChoicePicker, Slider, DateTimeInput) plus Table, BarChart, LineChart,
  StatusMark and Diff. Images must be images attached in that session; links
  open only http(s). Video and AudioPlayer show as one line.
- **Answers.** A button's action arrives as a human message whose text is one
  line (button and values) followed by a `<lophn-ui-action>` tag carrying the
  bound values as data. The answered revision locks; an old or answered
  revision cannot be answered again.
- **Checked before it reaches the person.** A component outside the catalog,
  a broken child id, an outside image URL, a non-http(s) link or a surface over
  64 KiB is refused with `invalid_input` and an issue path to fix.
- **Harness chat tabs.** A coding agent's `<a2ui>…</a2ui>` block in its reply
  is turned into the same surface. agy's `<agent-embed>` widgets are drawn
  inside the conversation (view only).

## How to adopt

Nothing is required. Use a surface when the person has to choose, compare or
correct values (a table of candidates with a pick, a form of settings to
confirm). Keep long reading in an artifact and secrets in `lophn ask secret`.
