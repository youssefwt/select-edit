# Visual Inspect & Edit — Implementation Details

This document covers the critical implementation decisions and mechanics of this specific codebase. It focuses on the parts that are non-obvious, easy to get wrong, or where the design has meaningful consequences. Mundane wiring (routing, env vars, etc.) is not covered.

---

## File Map

```
src/
  dev-plugins/
    babel-inspector-transform.ts   # Babel plugin: injects data-* on every JSX element
    inspector-plugin.ts            # Vite plugin: runs the Babel transform + HTTP endpoints
    file-updater.ts                # Server-side: AST-patches className/text in source files

  inspector/
    types.ts                       # Shared interfaces used across browser and server code
    useInspectorState.ts           # React state: mode (off/inspect), selection
    useHighlight.ts                # Hover state: tracks which DOM element is under the cursor
    InspectorOverlay.tsx           # Visual highlight box (pointer-events: none)
    InspectorRoot.tsx              # Orchestrator: owns all event listeners, renders all parts
    EditPanel.tsx                  # Slide-in panel: form fields, class chips, Apply logic
    ClassChip.tsx                  # Removable class token chip
    index.tsx                      # Barrel: exports InspectorRoot
```

---

## Part 1: Babel Transform (`babel-inspector-transform.ts`)

### What it does
This is a Babel plugin that visits every `JSXOpeningElement` node during compilation and injects tracking attributes. It runs at build/serve time, not in the browser.

### The two-track attribute system

This is the most critical and non-obvious part of the entire feature. Every JSX element gets **two sets** of attributes:

**Set A — Call-site attributes** (prepended with `unshift`, before all other attributes):
```
data-inspector-id   = base64url("filepath:line:col")
data-source-file    = "/abs/path/to/App.tsx"
data-source-line    = "42"
data-source-col     = "4"
data-inspector-tag  = "Button"
data-source-class   = "mt-4 font-bold"   (only for static className strings)
```

**Set B — Component-element attributes** (appended with `push`, after all other attributes):
```
data-comp-id    = base64url("filepath:line:col")
data-comp-file  = "/abs/path/to/button.tsx"
data-comp-line  = "8"
data-comp-col   = "3"
```

**Why the order matters critically:**

When a component spreads its props onto an element like this:
```tsx
// button.tsx
function Button({ className, ...props }) {
  return <button className={cn("base-classes", className)} {...props} />
}
```

In the compiled output, the `<button>` element has `{...props}` in its attribute list. JSX attribute spreading works like `Object.assign` — later attributes overwrite earlier ones.

- **Set A** attributes are prepended → when `{...props}` spreads, it **overwrites** them → the final DOM element ends up with the *call-site* values (App.tsx:42), which is what we want — it tells us where the button is *used*
- **Set B** attributes are appended → they come *after* `{...props}` → they are never overwritten → the final DOM element always retains the *component element's own* values (button.tsx:8)

So a `<button>` rendered from `<Button className="mt-4">` in App.tsx ends up with **both** locations on the same DOM element simultaneously. This is the mechanism that allows the panel to show "you're editing App.tsx:42" while also showing "these classes come from button.tsx:8".

### The `data-source-class` attribute

The DOM `class` attribute is not the same as the JSX `className` prop. For a reusable component, the DOM `class` will contain the merged result of the component's internal classes AND the call-site classes. If we read `el.getAttribute("class")` and write it back, we'd be injecting the entire merged string into App.tsx — which would break the component's own class logic.

The solution: inject `data-source-class` with the **literal string value** from the JSX source.

```tsx
<Button className="mt-4 font-bold">
// → data-source-class="mt-4 font-bold"

<Button className={cn("a", "b")}>
// → no data-source-class (absence = dynamic, editing not supported)

<Button>   // no className at all
// → data-source-class=""  (empty string = "no classes yet, but you can add")
```

The distinction between "absent" and "dynamic" is achieved by always injecting `data-source-class=""` when there is NO className prop, and never injecting it when the className IS a dynamic expression. So `data-source-class` present = editable; absent = dynamic/read-only.

### HMR idempotency

On hot reload, Babel runs again. Without a guard, it would keep prepending/appending attributes on every reload. The plugin checks for the presence of `data-inspector-id` at the start of each visit and bails out immediately if found:
```ts
const alreadyInstrumented = node.attributes.some(
  (attr) => attr.name.name === "data-inspector-id"
)
if (alreadyInstrumented) return
```

### The element ID

The `inspectorId` is `Buffer.from("filepath:line:col").toString("base64url")`. It's opaque in the DOM and URL-safe. The server decodes it to recover the exact source location. Using line+col (not just line) handles files with multiple elements on the same line.

---

## Part 2: Vite Plugin (`inspector-plugin.ts`)

### Two responsibilities in one plugin

The Vite plugin does two things:
1. **Transform hook** — runs the Babel transform on every `.tsx`/`.jsx` file (excluding node_modules)
2. **configureServer hook** — registers HTTP middleware for two API endpoints

### Critical: `filename: filepath`, not `filename: id`

Vite's `transform` hook provides an `id` parameter which can include HMR query strings like `/src/App.tsx?t=1715000000000`. If this is passed as `filename` to Babel, the generated `data-source-file` attribute and the `inspectorId` will both contain the query string. The server's path security check (`filePath.startsWith(root)`) will then fail because the path has garbage appended.

The fix is to strip query params before passing to Babel:
```ts
const [filepath] = id.split("?")
// use filepath for filter and as filename
```

### `enforce: "pre"` and ordering

The plugin is registered before `react()` in `vite.config.ts` and uses `enforce: "pre"`. This ensures the Babel transform runs on the **original source** before React's JSX transform processes it. If React's plugin ran first, the JSX would already be compiled to `React.createElement(...)` calls and the Babel JSX visitor would find nothing to instrument.

### The two HTTP endpoints

**`GET /api/inspector/file?path=...`**
Returns the raw source content of a file. Used by the UI when it needs to show the source. Path must start with the project root.

**`POST /api/inspector/update`**
Accepts `{ sourceFile, inspectorId, newClassName, newText? }` as JSON. Calls `applyUpdate()` and returns `{ ok: true }` or `{ error: "..." }`. Path security check is applied here too.

Both endpoints use Vite's Connect middleware (`configureServer`). They are only registered in dev mode because the plugin uses `apply: "serve"`.

---

## Part 3: File Updater (`file-updater.ts`)

### AST parsing with `recast`

`recast` wraps any AST parser and adds **format-preserving printing**. When you parse code with recast and then print it, only the nodes you actually modified produce new output — everything else is reprinted verbatim from the original source. This is critical: if we used `@babel/generator` directly, it would reformat the entire file.

The parser configuration:
```ts
recast.parse(source, {
  parser: {
    parse(code) {
      return babelParse(code, {
        sourceType: "module",
        plugins: ["typescript", "jsx"],
        tokens: true,  // required for recast's format preservation
      })
    }
  }
})
```

`tokens: true` is required — recast uses the token list to reconstruct original formatting.

### Finding the target element

The visitor matches `JSXOpeningElement` by line and column:
```ts
node.loc.start.line === line &&
node.loc.start.column === col - 1
// col - 1: we store 1-indexed (from Babel), AST is 0-indexed
```

### className update logic

Three cases:
1. `className` attribute exists and is a `StringLiteral` → replace its `.value`
2. `className` attribute exists but is NOT a `StringLiteral` (expression) → throw (this should never reach the server if the browser correctly detects dynamic classes, but it's a safety net)
3. `className` attribute doesn't exist AND `newClassName` is non-empty → insert a new `jsxAttribute`

If `newClassName` is empty string AND there's an existing className → remove the attribute entirely (clean source, no `className=""`).

### Text content update logic

When `newText` is present, the patcher navigates to the **parent** `JSXElement` of the matching `JSXOpeningElement` via `path.parent.node`. Then:

1. Checks if any children are `JSXExpressionContainer`, `JSXElement`, or `JSXFragment` — if so, throws. These represent dynamic content (`{variable}`) or nested elements that can't be safely replaced with a string.
2. If all children are `JSXText` (static text), replaces them with a single `JSXText` node containing the new value.

```ts
jsxEl.children = [b.jsxText(newText)]
```

---

## Part 4: Event Handling in InspectorRoot

### Why document-level listeners, not a capture div

The naive approach for pick mode is a full-screen transparent `<div>` positioned over the app that intercepts all mouse events. This was the initial implementation and it had a critical flaw: **the Babel transform would inject `data-inspector-id` on that div too**. When clicking anywhere in the preview, the click would "select" the overlay div itself. The tool was selecting its own overlay, then applying classes to the InspectorOverlay.tsx source file.

The correct approach: **no capture div**. Instead, event listeners are attached directly to `document`:

```ts
document.addEventListener("mousemove", onMouseMove)
document.addEventListener("click", onClick, { capture: true })
```

The `{ capture: true }` flag on the click listener is what prevents the element's own handlers from firing — capture-phase listeners run before any handlers on the target element itself.

The overlay component is now pure visual (just a positioned highlight box with `pointer-events: none`) and has no interaction role.

### Crosshair cursor injection

CSS `cursor: crosshair` needs to apply to every element in the entire page during pick mode. Setting it on the body or a container div is insufficient because any element with its own cursor style will override it.

The solution: inject a `<style>` tag into `<head>` when entering pick mode, and remove it on exit:
```ts
const styleEl = document.createElement("style")
styleEl.textContent = "* { cursor: crosshair !important; }"
document.head.appendChild(styleEl)
// removed in cleanup
```

### `exitInspect` vs `clearSelection`

The state hook has two separate exit actions:

- `exitInspect()` — sets mode to `"off"` but **keeps** the selection. Called when user clicks an element. This is needed because the panel should open while mode is `"off"` (if mode were still `"inspect"`, the full-screen event interceptors would still be active and the panel would be unreachable).
- `clearSelection()` — clears the selection (closes the panel). Called from the panel's onClose prop.

If only one action existed, you'd either close the panel on click or leave the interceptors active while the panel is open.

---

## Part 5: Class Resolution in InspectorRoot

When an element is clicked, the browser computes:

```ts
const callSiteSet = new Set(
  currentClassName.split(/\s+/).filter(Boolean)  // from data-source-class
)
const allDomClasses = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)
const componentClasses = allDomClasses.filter((c) => !callSiteSet.has(c))
```

`componentClasses` = everything in the DOM `class` that is NOT in the literal JSX `className` at the call site. These are the classes the component adds internally via its own `cn()` or `cva()` call.

This is purely a set subtraction. It's not perfect (a class could exist at both levels by coincidence), but in practice it's reliable and requires no server round-trip.

---

## Part 6: Style-to-Class Conversion in EditPanel

When the user changes a style form field and clicks Apply, the raw CSS values (e.g. `"16px"`) need to be converted to Tailwind utility classes (e.g. `"text-base"`).

The `toClass(property, value)` function handles this with lookup tables for spacing, font sizes, and font weights, and falls back to arbitrary values (`text-[17px]`) for anything not in the standard scale.

Before merging new classes, conflicting existing classes are removed. The `CONFLICTS` map defines which regex patterns each property conflicts with:
```ts
paddingTop: [/^p-/, /^py-/, /^pt-/]
```

So if you had `p-4` and change paddingTop to 8px, `p-4` is removed (since it sets all sides) and `pt-2` is added.

The merge happens in `mergeStyleChanges()`: for each style field that changed from its initial value, strip conflicting classes from the current class list and append the new class equivalent.

---

## Part 7: Text Content Detection

In `InspectorRoot.tsx`, text editing is only offered when the element has no element children:

```ts
const directText =
  el.children.length === 0 && (el.textContent ?? "").trim().length > 0
    ? el.textContent!.trim()
    : undefined
```

`el.children` (HTMLCollection) counts only element nodes, not text nodes. So `el.children.length === 0` means "only text nodes (or nothing)". Combined with `el.textContent.trim().length > 0`, this correctly identifies pure-text elements like `<button>Submit</button>` or `<h1>Welcome</h1>`.

Elements with dynamic text content (e.g. `<button>{label}</button>`) also pass this check from the DOM perspective — both render as text-only DOM elements. In this case, the file-updater's AST check catches it and returns an error, which the panel displays inline.

---

## Critical Integration Points

### Vite config order
```ts
plugins: [inspectorPlugin(), react(), tailwindcss()]
```
`inspectorPlugin()` **must** come before `react()`. The `enforce: "pre"` setting on the plugin ensures it processes JSX before React's transform converts it to `createElement` calls.

### Main entry gating
```tsx
{import.meta.env.DEV && <InspectorRoot />}
```
Vite statically replaces `import.meta.env.DEV` with `false` in production builds and tree-shakes the dead branch. The entire `inspector/` module tree is eliminated from the production bundle.

### Base UI Dialog import
The correct import for Base UI's Dialog component is:
```ts
import { Dialog } from "@base-ui/react/dialog"
```
Not `import * as Dialog` (that would give `undefined`). The module does a named re-export: `export * as Dialog from "./index.parts.js"`.
