import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import { InspectorOverlay } from "./InspectorOverlay"
import { EditPanel } from "./EditPanel"
import { useInspectorState } from "./useInspectorState"
import { useHighlight } from "./useHighlight"
import { getElementContext } from "react-grab/primitives"
import type { ComputedStyles, InspectorActivateMessage, InspectorSelectMessage, InspectorSelection } from "./types"
import { useDraftPreview } from "./useDraftPreview"

const isSandboxed =
  window !== window.parent ||
  new URLSearchParams(window.location.search).has("sandbox")

function toBase64Url(str: string): string {
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "")
}

// TODO (production): elementsFromPoint doesn't pierce shadow DOM roots or iframes.
// For shadow DOM, walk composedPath() instead. For iframes, forward the coordinates
// into the iframe's own document.
function findElAt(x: number, y: number, captureOverlay: Element): Element | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === captureOverlay) continue
    if (el.closest("[data-inspector-ui]")) return null
    return el
  }
  return null
}

function captureComputedStyles(el: Element): ComputedStyles {
  const s = window.getComputedStyle(el)
  return {
    display: s.display,
    paddingTop: s.paddingTop,
    paddingRight: s.paddingRight,
    paddingBottom: s.paddingBottom,
    paddingLeft: s.paddingLeft,
    marginTop: s.marginTop,
    marginRight: s.marginRight,
    marginBottom: s.marginBottom,
    marginLeft: s.marginLeft,
    gap: s.gap === "normal" ? "0px" : s.gap,
    width: s.width,
    height: s.height,
    color: s.color,
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    backgroundColor: s.backgroundColor,
    borderRadius: s.borderRadius.split(" ")[0] ?? s.borderRadius,
    opacity: s.opacity,
  }
}

export function InspectorRoot() {
  const { mode, selection, toggleMode, selectElement, clearSelection, exitInspect, setMode } =
    useInspectorState()
  const { hover, updateHover, clearHover } = useHighlight()
  const selectedElRef = useRef<Element | null>(null)
  const captureOverlayRef = useRef<HTMLDivElement | null>(null)

  useDraftPreview(isSandboxed)

  // Inject the selection outline rule once. CSS attribute avoids touching el.style,
  // so EditPanel's style snapshot stays clean. Also auto-tracks element size changes.
  useEffect(() => {
    const style = document.createElement("style")
    style.textContent = "[data-inspector-selected]{outline:2px solid #3b82f6 !important;outline-offset:2px !important;transition:none !important;}"
    document.head.appendChild(style)
    return () => { document.head.removeChild(style) }
  }, [])

  // Parent drives inspect mode via postMessage when sandboxed
  useEffect(() => {
    if (!isSandboxed) return
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as InspectorActivateMessage
      if (msg?.type !== "inspector:activate") return
      setMode(msg.mode)
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [setMode])

  useEffect(() => {
    if (mode !== "inspect") return
    const overlay = captureOverlayRef.current
    if (!overlay) return

    let rafId = 0
    let pendingX = 0
    let pendingY = 0

    const onMouseMove = (e: MouseEvent) => {
      pendingX = e.clientX
      pendingY = e.clientY
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        const el = findElAt(pendingX, pendingY, overlay)
        if (!el) { clearHover(); return }
        updateHover(el)
      })
    }

    const onMouseLeave = () => clearHover()

    const onClick = async (e: MouseEvent) => {
      const el = findElAt(e.clientX, e.clientY, overlay)
      if (!el) return

      // Capture all synchronous data before the async fiber walk.
      // getElementContext internally freeze/unfreeze React and CSS transitions to
      // capture pseudo-states — doing that after we've already snapshotted and
      // exited inspect mode prevents the freeze/unfreeze from causing a visible
      // flicker on elements that have hover/focus transitions.
      const className = el.getAttribute("class") ?? ""
      const boundingRect = el.getBoundingClientRect()
      const computedStyles = captureComputedStyles(el)
      const currentText =
        el.children.length === 0 && (el.textContent ?? "").trim()
          ? el.textContent!.trim()
          : undefined

      exitInspect()

      const ctx = await getElementContext(el)

      const filePath = ctx.filePath ?? ""
      const lineNumber = ctx.lineNumber ?? 0
      const columnNumber = ctx.columnNumber ?? 0
      const inspectorId = toBase64Url(`${filePath}:${lineNumber}:${columnNumber}`)

      const sel: InspectorSelection = {
        meta: {
          inspectorId,
          sourceFile: filePath,
          sourceLine: lineNumber,
          sourceColumn: columnNumber,
          tagName: el.tagName.toLowerCase(),
          componentName: ctx.componentName,
        },
        currentClassName: className,
        boundingRect,
        computedStyles,
        currentText,
      }

      if (isSandboxed) {
        const msg: InspectorSelectMessage = {
          type: "inspector:select",
          selection: {
            ...sel,
            boundingRect: {
              x: boundingRect.x, y: boundingRect.y,
              width: boundingRect.width, height: boundingRect.height,
              top: boundingRect.top, right: boundingRect.right,
              bottom: boundingRect.bottom, left: boundingRect.left,
            },
          },
        }
        window.parent.postMessage(msg, "*")
      } else {
        el.setAttribute("data-inspector-id", inspectorId)
        el.setAttribute("data-inspector-selected", "")
        selectedElRef.current = el
        selectElement(sel)
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggleMode()
    }

    overlay.addEventListener("mousemove", onMouseMove)
    overlay.addEventListener("mouseleave", onMouseLeave)
    overlay.addEventListener("click", onClick)
    window.addEventListener("keydown", onKeyDown)

    return () => {
      cancelAnimationFrame(rafId)
      overlay.removeEventListener("mousemove", onMouseMove)
      overlay.removeEventListener("mouseleave", onMouseLeave)
      overlay.removeEventListener("click", onClick)
      window.removeEventListener("keydown", onKeyDown)
      clearHover()
    }
  }, [mode, toggleMode, selectElement, exitInspect, updateHover, clearHover])

  // When selection clears, remove the stamps from the element.
  // Running as an effect (not inline in onClose) ensures EditPanel's own
  // cleanup effect runs first and can still find the element by data-inspector-id.
  useEffect(() => {
    if (selection !== null) return
    const el = selectedElRef.current
    if (el) {
      el.removeAttribute("data-inspector-id")
      el.removeAttribute("data-inspector-selected")
      selectedElRef.current = null
    }
  }, [selection])

  useEffect(() => {
    if (mode === "inspect") return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "i" && e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        toggleMode()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [mode, toggleMode])

  return (
    <>
      {mode === "inspect" && (
        <div
          ref={captureOverlayRef}
          data-inspector-ui
          style={{ position: "fixed", inset: 0, zIndex: 9989, cursor: "crosshair" }}
        />
      )}
      <InspectorOverlay hover={mode === "inspect" ? hover : null} />
      <EditPanel selection={selection} onClose={clearSelection} />

      <button
        data-inspector-ui
        type="button"
        onClick={toggleMode}
        title={mode === "inspect" ? "Exit Inspect (Alt+I or Esc)" : "Inspect Element (Alt+I)"}
        style={{ position: "fixed", bottom: "1rem", left: "1rem", zIndex: 99999 }}
        className={cn(
          "size-9 rounded-lg flex items-center justify-center border shadow-md transition-colors",
          mode === "inspect"
            ? "bg-blue-500 text-white border-blue-600"
            : "bg-background text-foreground border-border hover:bg-muted",
        )}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
          <path d="M13 13l6 6" />
        </svg>
      </button>
    </>
  )
}
