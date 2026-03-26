# Visual Inspect & Edit — Feature Specification

## Overview

Visual Inspect & Edit is a developer-mode tool embedded in the preview environment of an AI app-building platform. It allows a user to click on any rendered UI element in the preview, inspect its applied styles and content, edit them through a structured panel, and have those edits written back to the actual source file — with the preview hot-reloading instantly to reflect the change.

The experience is intentionally similar to browser DevTools "Styles" panel, but instead of editing ephemeral in-memory styles it edits the real source code. The user never has to open a file, find the right line, or manually type class names — they point, click, and change.

---

## Target User

A non-developer or semi-technical user building an app on an AI platform. They understand what padding, font size, or button text means, but they shouldn't need to know which file contains the component or how to edit JSX by hand.

---

## Feature Entry & Exit

- The tool is **dev-only**. It must not exist in production builds in any form — no extra DOM attributes, no overlay, no bundle weight.
- Activation is via a visible toggle button (always present in dev mode) and an optional keyboard shortcut (e.g. `Alt+I`).
- While active, the cursor changes globally to indicate "pick mode".
- `Escape` or clicking the toggle button exits pick mode.
- Clicking an element exits pick mode and opens the edit panel for that element.
- Closing the edit panel (Cancel, ✕, or Escape) returns to normal browsing mode without making any changes.

---

## Functional Requirements

### 1. Element Picking

- User can hover over any element in the preview and see a clear visual highlight (outline or overlay) showing which element will be selected.
- The highlight must accurately track which element is being targeted, not its parent or a wrapper.
- Clicking an element opens the Edit Panel for that element.
- Clicking must not trigger the element's own click handlers (e.g. clicking a button should not submit a form).

### 2. Edit Panel

The panel appears as a side panel (does not cover the preview entirely). It shows the following sections:

#### 2a. Element Identity
- The source file name and line number of where the element is used in the code.
- The HTML tag name of the element.

#### 2b. Content Editing
- If the element contains only direct text (e.g. `<button>Submit</button>`, `<h1>Welcome</h1>`), show an editable text field pre-filled with that text.
- Elements with nested child elements or dynamic expressions do not show this field.

#### 2c. Style Properties
Structured form fields for common visual properties, each pre-filled with the element's current computed value:
- **Layout**: display mode (block, flex, grid, inline, etc.), gap (for flex/grid)
- **Spacing**: padding and margin, each as four independent sides (top/right/bottom/left)
- **Sizing**: width, height
- **Typography**: font size, font weight, text color
- **Background**: background color
- **Border**: border radius
- **Effects**: opacity

Color fields show a color picker alongside a hex input. Values map to utility class equivalents when possible (e.g. `16px` → `text-base`) and fall back to arbitrary values otherwise.

#### 2d. Component Classes (read-only reference)
- If the element is a reusable component (e.g. `<Button>`), show the classes the component defines internally — these are not in the source where the component is used.
- Each class chip has a "copy to editable section" action, so the user can override a specific component class at the call site without replacing everything.
- Already-overridden classes are shown as greyed out.

#### 2e. Call-site Classes (editable)
- Shows the classes explicitly written at the point where the component is used in the source (e.g. `className="mt-4 font-bold"`).
- Each class is shown as a removable chip.
- An input field lets the user add new classes (space-separated, confirmed with Enter or an Add button).
- If the element uses a dynamic class expression (e.g. `cn(...)` or `cva(...)`), this section shows a warning that editing is not possible and explains why. The Apply button is disabled.

#### 2f. Attributes (read-only)
- List of non-class HTML attributes on the element (e.g. `type`, `href`, `aria-label`), shown for reference.

### 3. Applying Changes

- A single **Apply** button commits all pending changes (text, style form, and class edits) in one operation.
- Changes are written to the source file on disk via the dev server.
- On success, the panel closes and the preview reloads automatically via HMR within ~200ms.
- On failure, an inline error message appears in the panel footer without closing the panel.
- If nothing has changed from the original state, Apply still works (no-op write is acceptable).

### 4. Source Accuracy

- The element picked must map back to its **exact call site** in source — the file and line where the component or element is used (e.g. `App.tsx:42`), not where the component is defined.
- For reusable components, the user edits the **usage site** className, not the component's internal definition. The component's internal styles remain untouched.
- Class edits must be **additive or replacive at the call site only** — never touch component internals.

---

## Non-Functional Requirements

- **Zero production impact**: All instrumentation (source-tracking attributes) is injected only during dev builds. The production bundle must be clean.
- **Non-destructive file writes**: Source file edits must preserve all existing formatting, indentation, and unrelated code. Only the targeted prop value changes.
- **No extra dependencies for the end user**: The tool is self-contained in the platform's dev infrastructure.
- **Resilient to HMR**: If files change between picking an element and clicking Apply, the apply operation should still find the right element by its source location, which is re-stamped on each HMR cycle.

---

## Acceptance Criteria

| # | Scenario | Expected Result |
|---|---|---|
| 1 | User toggles inspect mode | Cursor becomes crosshair, toggle button changes state |
| 2 | User hovers over a `<button>` | Blue outline appears around the button only |
| 3 | User clicks the button | Inspect mode exits, panel opens showing `App.tsx:42 · <button>` |
| 4 | Panel shows padding values | Pre-filled with button's computed padding (e.g. `8px`) |
| 5 | User changes font size field | Value updates in the form, not yet applied to file |
| 6 | User clicks Apply | Source file className updated, panel closes, HMR reloads preview |
| 7 | User picks a `<Button>` component | Panel shows component classes (from `button.tsx`) AND call-site classes separately |
| 8 | User clicks a component class chip | Class copies into call-site editable section |
| 9 | User clicks Apply with that class added | Only the call-site `className` prop is updated in the file |
| 10 | User picks a `<h1>Hello</h1>` | "Content" section appears with "Hello" pre-filled |
| 11 | User edits text and clicks Apply | Source file JSX text is updated, HMR reloads |
| 12 | User picks element with `className={cn(...)}` | Warning banner shown, Apply button disabled |
| 13 | User runs production build | No `data-*` tracking attributes in the HTML output |
| 14 | User presses Escape during inspect mode | Mode exits, no element selected |
| 15 | User presses Escape with panel open | Panel closes, no changes saved |

---

## Out of Scope (v1)

- Editing dynamic class expressions (`cn()`, `cva()`) — shows a warning instead
- Multi-element selection or bulk editing
- Editing component-internal styles directly from the panel
- Undo/redo history
- Support for inline styles (`style={{...}}`)
- Editing non-text content (images, icons, etc.)
- Visual drag-to-resize or visual spacing handles
