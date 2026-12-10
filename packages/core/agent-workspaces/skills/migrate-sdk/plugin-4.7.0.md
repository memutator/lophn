# plugin contract 4.7.0

Previous: 4.6.0
Breaking: no. Existing plugins load with their current declarations.

Use `conversation.surface_component` to replace the renderer of one A2UI component on desktop. Use its catalog and component name joined by `/` as the key.

```json
{ "kind": "component", "id": "compact-metric", "slot": "conversation.surface_component", "key": "lophn:kit:1/Metric", "export": "CompactMetric" }
```

Use the app's visible catalog ID as the key prefix when replacing an app component. The host validates the original component contract before it displays the surface. Your component receives wire props, rendered children and the current lock. Render `next` to use the next registration or the original component. For an explicit user press call `onAction(name, context, label)` while the surface is unlocked.

Nothing is required of an existing plugin. Declare `"contract": "4.7.0"` in `plugin.json` to use this slot.

## Instruction diff

Use the new contract number for new plugins and select the catalog-qualified key when replacing a single A2UI component. When writing A2UI surfaces, attach local images by name and use Grid with Figure for paired photos.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 883b04a0f..b92b6fad2 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.6.0",
+  "contract": "4.7.0",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 38f850a6a..51f71110a 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -52,0 +53 @@ lophn plugin slots
+| `conversation.surface_component` | keyed | `{ catalog, component, id, props, locked, children, onAction, next, settings }`; e.g. `lophn:kit:1/Metric` or `lophn:app:<app-id>/Photo`. Props are the component's declared wire values. `next` renders the next registration or original component. Use `onAction(name, context, label)` for an explicit press when unlocked. |
diff --git a/packages/core/agent-workspaces/skills/lophn-screens/SKILL.md b/packages/core/agent-workspaces/skills/lophn-screens/SKILL.md
index 3257f5140..9a70cab59 100644
--- a/packages/core/agent-workspaces/skills/lophn-screens/SKILL.md
+++ b/packages/core/agent-workspaces/skills/lophn-screens/SKILL.md
@@ -19,0 +20 @@ Use a screen proactively whenever visual presentation beats prose — do not wai
+- Compare photos with `Grid` of `Figure` nodes. Set each figure's child to an `Image` and give it a caption when helpful. For matched thumbnails use the same Image variant and fit, such as header and cover. For a local image, run `lophn ui show --input-file surface.json --image photo=path.png` with `"url":"lophn-image:@photo"` in the JSON. Repeat `--image` with a different name for each file. A coding tab can attach PNG, JPEG, GIF or WebP up to 5 MiB per image.
```
