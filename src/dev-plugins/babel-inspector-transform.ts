import type { PluginObj, PluginPass, types as BabelTypes } from "@babel/core"

interface BabelAPI {
  types: typeof BabelTypes
}

export default function inspectorBabelPlugin({ types: t }: BabelAPI): PluginObj<PluginPass> {
  return {
    name: "babel-plugin-inspector",
    visitor: {
      JSXOpeningElement(path, state) {
        const node = path.node

        // Skip elements with no location info (synthetic nodes)
        if (!node.loc) return

        // Skip elements already instrumented (idempotency for HMR)
        const alreadyInstrumented = node.attributes.some(
          (attr) =>
            t.isJSXAttribute(attr) &&
            t.isJSXIdentifier(attr.name) &&
            attr.name.name === "data-inspector-id"
        )
        if (alreadyInstrumented) return

        const filename = state.filename ?? "<unknown>"
        const line = node.loc.start.line       // 1-indexed from Babel
        const column = node.loc.start.column + 1 // Babel is 0-indexed; store as 1-indexed

        // Generate stable base64url ID from "filepath:line:col"
        const id = Buffer.from(`${filename}:${line}:${column}`).toString("base64url")

        // Resolve tag name
        const tagName = t.isJSXIdentifier(node.name) ? node.name.name : "unknown"

        // Inspect the className prop to decide what to inject:
        //   • No className prop         → inject data-source-class=""  (can add classes)
        //   • className="literal"       → inject data-source-class="literal" (edit the string)
        //   • className={cn(...)}       → do NOT inject (absence = dynamic, editor shows warning)
        const classNameAttr = node.attributes.find(
          (attr): attr is BabelTypes.JSXAttribute =>
            t.isJSXAttribute(attr) &&
            t.isJSXIdentifier(attr.name) &&
            attr.name.name === "className",
        )
        const isDynamicClassName =
          classNameAttr != null && !t.isStringLiteral(classNameAttr.value)

        // Build the data-* attributes
        const attrs: BabelTypes.JSXAttribute[] = [
          t.jsxAttribute(t.jsxIdentifier("data-inspector-id"), t.stringLiteral(id)),
          t.jsxAttribute(t.jsxIdentifier("data-source-file"), t.stringLiteral(filename)),
          t.jsxAttribute(t.jsxIdentifier("data-source-line"), t.stringLiteral(String(line))),
          t.jsxAttribute(t.jsxIdentifier("data-source-col"), t.stringLiteral(String(column))),
          t.jsxAttribute(t.jsxIdentifier("data-inspector-tag"), t.stringLiteral(tagName)),
        ]

        // Inject data-source-class for static (or absent) classNames.
        // Dynamic expressions are excluded — their absence is the "read-only" signal.
        if (!isDynamicClassName) {
          const literalValue =
            classNameAttr && t.isStringLiteral(classNameAttr.value)
              ? classNameAttr.value.value
              : "" // no className prop at all
          attrs.push(
            t.jsxAttribute(
              t.jsxIdentifier("data-source-class"),
              t.stringLiteral(literalValue),
            ),
          )
        }

        // Prepend call-site tracking attributes (may be overwritten by a downstream
        // {...props} spread — that's intentional: the outermost call site wins).
        node.attributes.unshift(...attrs)

        // Append component-element tracking attributes AFTER all existing attributes
        // (including any {...props} spread). In JSX, later attributes win, so these
        // are never overwritten by a spread — they always reflect THIS element's own
        // source location, regardless of what the parent passes down.
        node.attributes.push(
          t.jsxAttribute(t.jsxIdentifier("data-comp-id"),   t.stringLiteral(id)),
          t.jsxAttribute(t.jsxIdentifier("data-comp-file"), t.stringLiteral(filename)),
          t.jsxAttribute(t.jsxIdentifier("data-comp-line"), t.stringLiteral(String(line))),
          t.jsxAttribute(t.jsxIdentifier("data-comp-col"),  t.stringLiteral(String(column))),
        )
      },
    },
  }
}
