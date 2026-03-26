import { useState, useCallback } from "react"
import type { InspectorElementMeta } from "./types"

export interface HoverState {
  rect: DOMRect
  meta: InspectorElementMeta
}

export function useHighlight() {
  const [hover, setHover] = useState<HoverState | null>(null)

  const updateHover = useCallback((el: Element) => {
    setHover({
      rect: el.getBoundingClientRect(),
      meta: {
        inspectorId: el.getAttribute("data-inspector-id")!,
        sourceFile: el.getAttribute("data-source-file")!,
        sourceLine: parseInt(el.getAttribute("data-source-line")!, 10),
        sourceColumn: parseInt(el.getAttribute("data-source-col")!, 10),
        tagName: el.getAttribute("data-inspector-tag") ?? el.tagName.toLowerCase(),
        componentName: null,
      },
    })
  }, [])

  const clearHover = useCallback(() => setHover(null), [])

  return { hover, updateHover, clearHover }
}
