export interface InspectorElementMeta {
  inspectorId: string
  sourceFile: string
  sourceLine: number
  sourceColumn: number
  tagName: string
  componentName: string | null
}

export interface ComputedStyles {
  display: string
  paddingTop: string
  paddingRight: string
  paddingBottom: string
  paddingLeft: string
  marginTop: string
  marginRight: string
  marginBottom: string
  marginLeft: string
  gap: string
  width: string
  height: string
  color: string
  fontSize: string
  fontWeight: string
  backgroundColor: string
  borderRadius: string
  opacity: string
}

export interface InspectorSelection {
  meta: InspectorElementMeta
  currentClassName: string
  boundingRect: DOMRect
  computedStyles: ComputedStyles
  currentText?: string
}

export interface UpdatePayload {
  sourceFile: string
  inspectorId: string
  newClassName: string
  /** New text content to write into the element's JSX children. Only set when text changed. */
  newText?: string
}

/** Plain-object form of DOMRect — safe to structured-clone across frames. */
export interface SerializedRect {
  x: number
  y: number
  width: number
  height: number
  top: number
  right: number
  bottom: number
  left: number
}

/**
 * Sent TO the iframe by the parent to activate or deactivate inspect mode.
 * mode "inspect" = enter, "off" = exit.
 */
export interface InspectorActivateMessage {
  type: "inspector:activate"
  mode: "inspect" | "off"
}

/**
 * Sent FROM the iframe TO the parent when the user clicks an element.
 * The parent uses this to render its own inspector sidebar.
 */
export interface InspectorSelectMessage {
  type: "inspector:select"
  selection: Omit<InspectorSelection, "boundingRect"> & { boundingRect: SerializedRect }
}

/**
 * The final writable state of an element — the className string after merging
 * all style changes (same value that would be written to disk) plus optional text.
 * Used for both draft preview and disk apply.
 */
export interface InspectorEdits {
  inspectorId: string
  sourceFile: string
  /** Final merged Tailwind className string, ready to write to JSX. */
  className: string
  /** New text content. Only include when text was changed. */
  text?: string
}

/** Parent → iframe: apply edits to the DOM as a live preview (no disk write). */
export interface InspectorDraftMessage {
  type: "inspector:draft"
  edits: InspectorEdits
}

/** Parent → iframe: write edits to disk via the Vite dev server. */
export interface InspectorApplyMessage {
  type: "inspector:apply"
  edits: InspectorEdits
}

/** Parent → iframe: discard draft and restore the element's original DOM state. */
export interface InspectorRevertMessage {
  type: "inspector:revert"
  inspectorId: string
}

export type InspectorMessage =
  | InspectorActivateMessage
  | InspectorSelectMessage
  | InspectorDraftMessage
  | InspectorApplyMessage
  | InspectorRevertMessage
