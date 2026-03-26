import * as recast from "recast"
import { parse as babelParse } from "@babel/parser"
import { readFileSync, writeFileSync } from "node:fs"
import type { namedTypes as n } from "ast-types"

export async function applyUpdate(params: {
  sourceFile: string
  inspectorId: string
  newClassName: string
  newText?: string
}): Promise<void> {
  const { sourceFile, inspectorId, newClassName, newText } = params

  // Step 1: Decode inspectorId → "filepath:line:col"
  const decoded = Buffer.from(inspectorId, "base64url").toString("utf8")

  // Step 2: Split from the end to handle Windows paths with colons
  const parts = decoded.split(":")
  const col = parseInt(parts.at(-1)!, 10)
  const line = parseInt(parts.at(-2)!, 10)

  // Step 3: Read the source file
  const source = readFileSync(sourceFile, "utf8")

  // Step 4: Parse with recast using babel parser
  const ast = recast.parse(source, {
    parser: {
      parse(code: string) {
        return babelParse(code, {
          sourceType: "module",
          plugins: ["typescript", "jsx"],
          tokens: true,
        })
      },
    },
  })

  let elementFound = false

  // Step 5 & 6: Traverse and find the matching JSXOpeningElement
  recast.visit(ast, {
    visitJSXOpeningElement(path) {
      const node = path.node as n.JSXOpeningElement

      if (
        node.loc &&
        node.loc.start.line === line &&
        node.loc.start.column === col - 1 // we stored 1-indexed; Babel is 0-indexed
      ) {
        elementFound = true

        const attrs = node.attributes as n.JSXAttribute[]

        // Step 7: Find existing className attribute
        const classNameIndex = attrs.findIndex(
          (attr): attr is n.JSXAttribute =>
            recast.types.namedTypes.JSXAttribute.check(attr) &&
            recast.types.namedTypes.JSXIdentifier.check(attr.name) &&
            (attr.name as n.JSXIdentifier).name === "className"
        )

        if (classNameIndex !== -1) {
          const classAttr = attrs[classNameIndex] as n.JSXAttribute

          // Step 8: If value is NOT a StringLiteral, throw
          if (
            !classAttr.value ||
            !recast.types.namedTypes.StringLiteral.check(classAttr.value)
          ) {
            throw new Error(
              "className is a dynamic expression — manual editing required"
            )
          }

          if (newClassName === "") {
            // Step 9: Remove the className attribute entirely
            attrs.splice(classNameIndex, 1)
          } else {
            // Step 10: Replace the StringLiteral value
            ;(classAttr.value as n.StringLiteral).value = newClassName
          }
        } else if (newClassName !== "") {
          // Step 11: Insert a new className attribute
          const b = recast.types.builders
          const newAttr = b.jsxAttribute(
            b.jsxIdentifier("className"),
            b.stringLiteral(newClassName)
          )
          attrs.push(newAttr)
        }

        // Step 11b: Update text content if requested
        if (newText !== undefined) {
          const jsxEl = path.parent.node as n.JSXElement
          const b = recast.types.builders
          // Refuse to overwrite dynamic content (expression containers, nested elements)
          const hasComplexChildren = jsxEl.children?.some(
            (child) =>
              recast.types.namedTypes.JSXExpressionContainer.check(child) ||
              recast.types.namedTypes.JSXElement.check(child) ||
              recast.types.namedTypes.JSXFragment.check(child)
          )
          if (hasComplexChildren) {
            throw new Error(
              "Cannot edit text: element has dynamic or nested content"
            )
          }
          jsxEl.children = [b.jsxText(newText)]
        }

        this.traverse(path)
        return
      }

      this.traverse(path)
    },
  })

  // Step 12: Throw if element not found
  if (!elementFound) {
    throw new Error(`Element at ${line}:${col} not found in ${sourceFile}`)
  }

  // Step 13: Write back
  writeFileSync(sourceFile, recast.print(ast).code, "utf8")
}
