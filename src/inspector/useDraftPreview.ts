import { useEffect, useRef } from "react"
import type { InspectorDraftMessage, InspectorApplyMessage, InspectorRevertMessage } from "./types"

interface DOMSnapshot {
  className: string
  text: string | null
  componentClasses: string[]
}

function getComponentClasses(el: Element): string[] {
  const sourceClass = el.getAttribute("data-source-class") ?? ""
  const sourceSet = new Set(sourceClass.split(/\s+/).filter(Boolean))
  const allClasses = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)
  return allClasses.filter((c) => !sourceSet.has(c))
}

function applyToDOM(el: Element, snapshot: DOMSnapshot, className: string, text: string | undefined) {
  const merged = [...className.split(/\s+/).filter(Boolean), ...snapshot.componentClasses]
    .join(" ")
  el.setAttribute("class", merged)
  if (text !== undefined && el.children.length === 0) {
    el.textContent = text
  }
}

export function useDraftPreview(enabled: boolean) {
  const snapshots = useRef(new Map<string, DOMSnapshot>())

  useEffect(() => {
    if (!enabled) return

    const onMessage = async (e: MessageEvent) => {
      const msg = e.data as InspectorDraftMessage | InspectorApplyMessage | InspectorRevertMessage
      if (!msg?.type) return

      if (msg.type === "inspector:draft") {
        const { inspectorId, className, text } = msg.edits
        const el = document.querySelector(`[data-inspector-id="${inspectorId}"]`)
        if (!el) return

        if (!snapshots.current.has(inspectorId)) {
          snapshots.current.set(inspectorId, {
            className: el.getAttribute("class") ?? "",
            text: el.children.length === 0 ? (el.textContent ?? "") : null,
            componentClasses: getComponentClasses(el),
          })
        }

        applyToDOM(el, snapshots.current.get(inspectorId)!, className, text)
        return
      }

      if (msg.type === "inspector:revert") {
        const { inspectorId } = msg
        const snapshot = snapshots.current.get(inspectorId)
        if (!snapshot) return
        const el = document.querySelector(`[data-inspector-id="${inspectorId}"]`)
        if (el) {
          el.setAttribute("class", snapshot.className)
          if (snapshot.text !== null) el.textContent = snapshot.text
        }
        snapshots.current.delete(inspectorId)
        return
      }

      if (msg.type === "inspector:apply") {
        const { inspectorId, sourceFile, className, text } = msg.edits
        try {
          const res = await fetch("/api/inspector/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sourceFile, inspectorId, newClassName: className, newText: text }),
          })
          const data = (await res.json()) as { ok?: boolean; error?: string }
          if (!res.ok || data.error) throw new Error(data.error ?? "Update failed")
          snapshots.current.delete(inspectorId)
        } catch (err) {
          console.error("[inspector] apply failed:", err)
        }
      }
    }

    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [enabled])
}
