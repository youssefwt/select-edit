# Visual Inspect & Edit — Architecture Overview

This document describes the system design of the Visual Inspect & Edit feature at a conceptual level. It avoids framework-specific details so the approach can be adapted to any stack (React, Vue, Svelte, Angular, etc.) and any build tool (Vite, Webpack, Next.js, etc.).

---

## The Core Problem

A running app in a browser has no direct connection to the source files on disk. The browser knows about DOM nodes, computed styles, and event handlers — but not which file a `<button>` came from, or what line of source code it lives on.

To bridge this gap, the system needs to **stamp source location information onto DOM elements at build time**, so that at runtime, when a user clicks an element, the app can read that information from the DOM and use it to locate and modify the correct place in the source file.

This is the same fundamental insight behind browser DevTools' "Go to source" feature, but applied in reverse: instead of jumping from source to DOM, we use the DOM to jump back to source and write changes.

---

## Three-Part Architecture

The system has three distinct parts, each with a clear responsibility:

```
┌─────────────────────────────────────────────────────────────────────────┐
│  PART 1: Source Instrumentation (Build Time)                            │
│  Stamps every UI element with its source location during compilation    │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ Produces data-* attributes on DOM elements
                               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  PART 2: Runtime Inspector UI (Browser)                                 │
│  Reads source location from DOM, shows edit panel, sends changes        │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ Sends update request with location + new value
                               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  PART 3: Dev Server File Patcher (Server)                               │
│  Receives update request, patches the source file on disk               │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Part 1: Source Instrumentation

### Purpose
Attach source location metadata to every UI element at build time, so the information is available in the running browser.

### How it works
A **build-time transform** — a compiler plugin, loader, or transform step — processes every template/component file before it runs. For each UI element definition it encounters, it injects tracking attributes that carry:

- A **unique element identifier** (derived from file path + line + column)
- The **source file path**
- The **source line and column numbers**
- The **tag name** (div, button, h1, etc.)
- The **static className value** (if the element has a literal string className; absent if it's a dynamic expression)

These attributes are added to the rendered DOM output. Because they are added at the compiler level (not at runtime), they are always accurate and always in sync with the actual source location — no guessing, no heuristics.

### Critical design decision: call-site vs. component definition

When using reusable components, an element like `<Button className="mt-4">` in `App.tsx` ultimately renders a `<button>` tag defined inside `Button.tsx`. The DOM element needs to carry **two sets** of source information:

1. **Call-site info**: where `<Button>` is used — `App.tsx:42`. This is what gets edited when the user changes call-site classes.
2. **Component element info**: where the inner `<button>` is defined — `Button.tsx:8`. This tells us where the component's internal classes live.

The way to achieve this is through **attribute precedence** in the template language. When props are spread from a parent onto a child (e.g. `<button {...props} />`), the call-site info (passed via props) is overwritten by later attributes, so:
- Call-site tracking attributes are injected **before** props spreads → they get overwritten → the spread wins → call-site info flows through naturally
- Component-element tracking attributes are injected **after** all other attributes → they are never overwritten → they always reflect the component's own element

This means a single DOM element can carry both sets of location data simultaneously.

### Why not just read from React/framework internals?

Frameworks often expose internal fiber/node structures that contain source info, but these are:
- Internal APIs that can change at any time
- Not always available in production or minified builds
- Inconsistent across framework versions

Explicit `data-*` attributes injected at build time are stable, readable from plain JS, and framework-agnostic.

### Production safety

The instrumentation transform must only apply during development builds. In production, no tracking attributes should be present. This is achieved by gating the transform on the build mode (e.g. `NODE_ENV !== 'production'` or equivalent).

---

## Part 2: Runtime Inspector UI

### Purpose
Provide the user interface for picking elements, displaying their properties, and sending edit requests to the server.

### Components

#### 2a. Mode Controller
Manages the overall state of the tool: inactive, pick mode (user is hovering to select), or panel mode (element selected, panel open).

- Handles the toggle keyboard shortcut (e.g. `Alt+I`)
- Handles `Escape` to exit
- Owns the currently selected element state

#### 2b. Pick Overlay
A visual layer that activates during pick mode:

- Intercepts mouse movement to track which element is being hovered
- Shows a visible highlight (colored outline or semi-transparent box) around the hovered element
- When an element is clicked: prevents the click from reaching the element's own handlers, reads the tracking attributes from the DOM, builds an "element selection" record, and hands it to the mode controller

The key challenge here is **event interception** — clicks must be caught before the page's own click handlers fire. This requires attaching to the event in the capture phase (most platforms support this distinction).

#### 2c. Element Resolution
When an element is clicked, the following data is collected:

- Source file, line, and column (from tracking attributes)
- The literal className from source (from the tracking attribute, not the merged DOM class)
- Whether the className is dynamic (cn/cva/expression)
- Component-level classes (all DOM classes minus the call-site classes)
- Computed styles from the browser's computed style API
- Direct text content (if the element has only text children, no nested elements)
- Other HTML attributes

This data is bundled into an "element selection" record that drives the entire edit panel.

#### 2d. Edit Panel
A side panel that displays and allows editing of all collected data:

- Pre-fills all fields from the element selection record
- Tracks local changes (the user hasn't applied yet)
- On Apply: serializes all changes and POSTs them to the dev server endpoint
- Shows success (closes panel, HMR takes over) or error (inline message)

The panel must clearly distinguish between:
- **Editable data**: call-site classes, style properties, text content
- **Read-only reference data**: component-internal classes, HTML attributes
- **Not editable with this tool**: dynamic class expressions

---

## Part 3: Dev Server File Patcher

### Purpose
Receive edit requests from the browser, find the exact location in source, make the minimal change, and write the file back to disk.

### How it works

The server exposes an HTTP endpoint (or equivalent IPC channel) that accepts:
- The source file path
- The element's unique identifier (encoding the file/line/col)
- The new className string
- Optionally, new text content

On receiving a request:

1. **Decode the element identifier** to recover the exact line and column in the source file
2. **Parse the source file** into an Abstract Syntax Tree (AST) using a parser that understands the template syntax (JSX, SFC, etc.)
3. **Find the target element** in the AST by matching the line and column
4. **Modify the relevant AST node** — replace the className string value, or replace the text children
5. **Print the modified AST back to source code**, preserving all original formatting
6. **Write the file to disk** — the build tool's file watcher picks up the change and triggers hot reload automatically

### Why AST patching (not string replacement)?

String replacement (regex or indexOf) is brittle:
- Multiple elements can be on the same line
- Minified or formatted differently than expected
- Whitespace differences cause mismatches

AST patching works at the structural level: it finds "the JSXOpeningElement node at line 42, column 4" and modifies only its `className` attribute. All surrounding code is printed back exactly as it was parsed, with only the targeted node changed.

### Safety checks

Before writing, the patcher must verify:
- The file path is within the project root (prevent path traversal attacks)
- The `className` attribute value is a string literal (refuse to overwrite dynamic expressions — `cn()`, `cva()`, template literals)
- For text updates: the element's children contain only static text, not dynamic expressions or nested elements

### Connection to HMR

The file patcher does **not** trigger hot reload directly. It simply writes the file. The build tool's file watcher (chokidar, webpack watch, etc.) detects the change and triggers hot module replacement automatically. This is the cleanest separation of concerns: the patcher's only job is to write correct source code.

---

## Data Flow: End to End

```
User clicks element in browser
         │
         ▼
Pick Overlay intercepts click (capture phase)
  → reads data-source-file, data-source-line, data-source-col
  → reads data-source-class (literal className from source)
  → reads data-comp-* (component element's own location)
  → reads el.children (for text detection)
  → calls getComputedStyle(el) for pre-filling style form
         │
         ▼
Element selection record is built and passed to Edit Panel
  → panel opens pre-filled with all values
         │
User makes edits (changes classes, style values, text)
         │
         ▼
User clicks Apply
  → style form changes are converted to utility classes
  → merged with class chip edits
  → payload built: { sourceFile, elementId, newClassName, newText? }
         │
         ▼
POST /dev/inspector/update (or equivalent)
         │
         ▼
Server receives payload
  → decodes elementId → file:line:col
  → parses source file to AST
  → finds JSXOpeningElement at line:col
  → replaces className StringLiteral value
  → if newText: replaces JSXText children
  → prints AST back to string (format-preserving)
  → writes file to disk
         │
         ▼
Build tool file watcher detects change
  → triggers HMR
  → browser receives update
  → UI re-renders with new source
         │
         ▼
Panel closes
```

---

## Key Design Principles

### Minimal surface area
The feature touches production code in zero ways. No runtime overhead, no extra code shipped to users, no behavior changes. It is 100% a dev-time overlay.

### Source as the single source of truth
The feature never patches runtime state or DOM directly. Every edit goes through the source file. This means the change is persistent, version-controlled, and consistent with what the AI code generator produced.

### Non-destructive writes
The file patcher only changes what it's told to change. All other code in the file — imports, other components, logic, comments — is untouched. This is critical for user trust and for compatibility with AI-generated code that may have specific formatting conventions.

### Separation between "where it's used" and "what it is"
When editing a reusable component, the tool edits the **usage site** (where `<Button>` is called), not the component definition (where the `<button>` element lives). This is the only safe behavior: editing the component definition would affect every usage across the entire app.

---

## Adapting to Other Stacks

| Concern | React/JSX | Vue SFC | Svelte | Angular |
|---|---|---|---|---|
| Source instrumentation | Babel/SWC plugin | Vite plugin + SFC transform | Svelte preprocessor | Angular compiler plugin |
| Attribute injection | JSX attributes | template attributes | element attributes | host bindings |
| AST patching | `@babel/parser` + `recast` | `vue/compiler-sfc` | `svelte/compiler` | TypeScript compiler API |
| Dev server hook | Vite middleware | Vite middleware | Vite middleware | Angular CLI plugin |
| HMR trigger | Vite HMR | Vite HMR | Vite HMR | webpack HMR |

The three-part architecture remains the same. Only the AST tooling and the template syntax differ.
