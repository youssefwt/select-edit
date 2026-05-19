import { useState, useCallback } from "react"

export interface HoverState {
  rect: DOMRect
  tagName: string
}

export function useHighlight() {
  const [hover, setHover] = useState<HoverState | null>(null)

  const updateHover = useCallback((el: Element) => {
    setHover({
      rect: el.getBoundingClientRect(),
      tagName: el.tagName.toLowerCase(),
    })
  }, [])

  const clearHover = useCallback(() => setHover(null), [])

  return { hover, updateHover, clearHover }
}
