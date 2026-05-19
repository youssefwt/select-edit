import { useState, useCallback } from "react"
import type { InspectorSelection } from "./types"

export type InspectorMode = "off" | "inspect"

export function useInspectorState() {
  const [mode, setMode] = useState<InspectorMode>("off")
  const [selection, setSelection] = useState<InspectorSelection | null>(null)

  const toggleMode = useCallback(() => {
    setMode((m) => {
      if (m === "inspect") {
        setSelection(null)
        return "off"
      }
      return "inspect"
    })
  }, [])

  const selectElement = useCallback((sel: InspectorSelection) => {
    setSelection(sel)
  }, [])

  const clearSelection = useCallback(() => {
    setSelection(null)
  }, [])

  // Exit inspect mode without clearing selection (used when clicking an element)
  const exitInspect = useCallback(() => {
    setMode("off")
  }, [])

  return { mode, selection, toggleMode, selectElement, clearSelection, exitInspect, setMode }
}
