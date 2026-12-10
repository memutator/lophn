A surface is a flat list of components that refer to each other by id; exactly one has the id "root".
Send {"version": "1.0", "createSurface": {"surfaceId": "...", "catalogId": "<catalog id>", "components": [...], "dataModel": {...}}}. Each component is {"id", "component": "<Name>", ...props}.
Rules:
- A prop value is a literal, a binding {"@path": "/json/pointer"} to the surface data model, or a call {"@call": "<function>", "args": {...}}. In a list template a path without a leading "/" is relative to the item. A literal object key that starts with "@" is written "@@".
- Use Heading, Grid and Figure to compose a visual answer. Keep the takeaway in the conversation and use the surface for comparisons, photos or interaction.
- Inputs only change the surface's own data model. A Button whose action is {"event": {"name", "context": {...}}} sends the name and the bound context to you as the user's next message; the answered surface is then locked.
- A surface is at most 65536 bytes of canonical JSON. A component has one parent.
- Use an attached image URL. For a local image pass --image name=path to lophn ui show or update and put "lophn-image:@name" in the Image url. An existing ledger message image uses "lophn-image:<sha256>". Remote URLs are unavailable.
- openUrl opens http and https URLs only.
- TextField has no "obscured" variant. Never ask for secrets in a surface.
- DateTimeInput values are YYYY-MM-DD (date), HH:mm (time) or YYYY-MM-DDTHH:mm (both), with no time zone.

Catalog "lophn:kit:1"
Components:
- Row(children (ids or template), justify?, align?): Lay children out horizontally in one row.
- Column(children (ids or template), justify?, align?): Stack children vertically.
- List(children (ids or template), direction? (vertical|horizontal), align?): Repeat one template component for each item of a data model list, or list fixed children.
- Card(child): Group one independent object on a surface; never put a Card inside a Card.
- Tabs(tabs: [{title, child}]): Switch between views of the same level on one surface; one Column per tab.
- Modal(trigger (id, usually a Button), content (id)): Open content in a dialog that stops the work until it is answered.
- Divider(axis? (horizontal|vertical)): A thin line that separates two groups.
- Text(text, variant? (caption|body)): Plain text in the surface's type scale; use caption for secondary notes.
- Image(url, description?, fit?, variant?): Show an image attached to this conversation.
- Icon(name (A2UI icon name) or {svgPath}): One line icon next to text; use a Button for an action.
- Video(url, posterUrl?): Named for A2UI compatibility; only lophn-image sources exist, so it shows as one line of text.
- AudioPlayer(url, description?): Named for A2UI compatibility; only lophn-image sources exist, so it shows as one line of text.
- Button(child (id, usually Text), action ({event:{name, context?, userMessage?}} or {functionCall}), variant? (default|primary|borderless)): A plain action with a text child; the one main action of a surface is variant primary. Its event is sent to you as the user's next message.
- TextField(label, value (bind with @path), placeholder?, variant? (shortText|longText|number)): Take a short text, several lines (longText) or a number; the value only changes the surface's data model until a Button sends it.
- CheckBox(label, value (boolean, bind with @path)): A choice that is submitted later with a Button.
- ChoicePicker(options: [{label, value}], value (string list, bind with @path), label?, variant? (mutuallyExclusive|multipleSelection), displayStyle? (checkbox|chips), filterable?): Pick one or several of a few options; chips for few, filterable for long lists.
- Slider(value (number, bind with @path), max, min? (0), steps?, label?): Pick a number in a range.
- DateTimeInput(value, enableDate?, enableTime?, min?, max?, label?): Take a date, a time or both. Date only: YYYY-MM-DD, time only: HH:mm, both: YYYY-MM-DDTHH:mm, with no time zone. enableDate and enableTime choose the form (neither: date); an unset value is an empty string.
- Table(columns: [{id, header, kind (text|number|time), unit?}], rows (array of objects keyed by column id, or @path); time cells are ISO 8601 strings): Rows and columns of text, number and time cells; for comparing several things.
- BarChart(categories, series: [{key, label, values (numbers or null)}], stacked?, xLabel): Compare values across categories, optionally stacked; for change over time use LineChart.
- LineChart(x (ISO 8601 date-times with offset, ascending), series: [{key, label, values}], xLabel): Show how values change over time.
- StatusMark(tone (good|warning|serious|critical|neutral), label): One status shown with color, icon and text.
- Diff(before, after, maxLines?): A line diff between two texts; long diffs fold. Pass both texts, not line numbers.
- Grid(children (ids or template), columns? (1–4, default 2)): Place photos, cards or metrics side by side and wrap them as the available width shrinks.
- Figure(child (id), caption?): Place a caption under a photo, chart or other visual.
- Heading(text): Name a section of a longer surface.
- Metric(label, value (text or number), detail?): Display one key value with its label and optional context.
- Disclosure(label, child (id)): Let the reader reveal optional detail in place, without sending a turn.
Functions: required(value), regex(value, pattern), length(value, min?, max?), numeric(value, min?, max?), email(value), formatString(value), formatNumber(value, decimals?, grouping?), formatCurrency(value, currency, decimals?, grouping?), formatDate(value, format), pluralize(value, other, zero?, one?, two?, few?, many?), openUrl(url), and(values), or(values), not(value)
