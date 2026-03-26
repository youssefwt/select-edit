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
  /** Call-site element info (e.g. <Button className="mt-2"> in App.tsx) */
  meta: InspectorElementMeta
  /** The literal className string from the JSX source (e.g. "mt-2 font-bold").
   *  Empty string when no className prop exists on the element in source.
   *  Use isDynamicClassName to distinguish "absent" from "dynamic expression". */
  currentClassName: string
  /** True when className is a dynamic expression like cn(...) or cva(...).
   *  In that case currentClassName is "" and the editor should show a warning. */
  isDynamicClassName: boolean
  currentAttributes: Record<string, string>
  boundingRect: DOMRect
  computedStyles: ComputedStyles
  /** The component element's own source location (e.g. <button> in button.tsx).
   *  Undefined when call site and component element are the same (plain DOM elements). */
  componentMeta?: InspectorElementMeta
  /** Classes coming from the component definition (DOM classes − call-site classes).
   *  These can be overridden by adding them to the call-site className. */
  componentClasses: string[]
  /** Direct text content of the element, only set when the element has no element children
   *  (i.e. it's a pure-text node like <button>Label</button> or <h1>Title</h1>). */
  currentText?: string
}

export interface UpdatePayload {
  sourceFile: string
  inspectorId: string
  newClassName: string
  /** New text content to write into the element's JSX children. Only set when text changed. */
  newText?: string
}
