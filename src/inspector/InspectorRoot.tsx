import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import { InspectorOverlay } from "./InspectorOverlay"
import { EditPanel } from "./EditPanel"
import { useInspectorState } from "./useInspectorState"
import { useHighlight } from "./useHighlight"
import type { ComputedStyles, InspectorActivateMessage, InspectorSelectMessage, InspectorSelection } from "./types"
import { useDraftPreview } from "./useDraftPreview"

const isSandboxed =
  window !== window.parent ||
  new URLSearchParams(window.location.search).has("sandbox")

// Uses elementsFromPoint to find the topmost app element under the cursor,
// then walks up to the nearest ancestor stamped with data-inspector-id by the Babel plugin.
function findInspectorElAt(x: number, y: number, captureOverlay: Element): Element | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === captureOverlay) continue
    if (el.closest("[data-inspector-ui]")) return null
    let target: Element | null = el
    while (target) {
      if (target.hasAttribute("data-inspector-id")) return target
      target = target.parentElement
    }
    return null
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
  // so EditPanel's style snapshot stays clean. transition:none prevents transition-all
  // on the element from animating the outline appearing.
  useEffect(() => {
    const style = document.createElement("style")
    style.textContent = "[data-inspector-selected]{outline:2px solid #3b82f6 !important;outline-offset:2px !important;transition:none !important;}"
    document.head.appendChild(style)
    return () => { document.head.removeChild(style) }
  }, [])

  // When sandboxed, the parent drives inspect mode via postMessage.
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
        const el = findInspectorElAt(pendingX, pendingY, overlay)
        if (!el) { clearHover(); return }
        updateHover(el)
      })
    }

    const onMouseLeave = () => clearHover()

    const onClick = (e: MouseEvent) => {
      const el = findInspectorElAt(e.clientX, e.clientY, overlay)
      if (!el) return

      // Call-site info — data-inspector-* may be overwritten by a {...props} spread,
      // so it ends up reflecting the outermost call-site (e.g. <Button> in App.tsx).
      const callSiteId   = el.getAttribute("data-inspector-id")!
      const callSiteFile = el.getAttribute("data-source-file")!
      const callSiteLine = parseInt(el.getAttribute("data-source-line")!, 10)
      const callSiteCol  = parseInt(el.getAttribute("data-source-col")!, 10)
      const callSiteTag  = el.getAttribute("data-inspector-tag") ?? el.tagName.toLowerCase()

      // Component-element info — data-comp-* is appended AFTER spreads in Babel, so
      // it always reflects THIS DOM element's own source location (e.g. <button> in button.tsx).
      const compId   = el.getAttribute("data-comp-id")
      const compFile = el.getAttribute("data-comp-file")
      const compLine = el.getAttribute("data-comp-line")
      const compCol  = el.getAttribute("data-comp-col")

      // Call-site className (the literal string written in JSX, not the merged DOM value)
      const hasSourceClass = el.hasAttribute("data-source-class")
      const currentClassName = el.getAttribute("data-source-class") ?? ""
      const isDynamicClassName =
        !hasSourceClass && (el.getAttribute("class") ?? "").trim().length > 0

      // Component classes = all DOM classes that are NOT in the call-site className.
      const callSiteSet = new Set(currentClassName.split(/\s+/).filter(Boolean))
      const allDomClasses = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)
      const componentClasses = allDomClasses.filter((c) => !callSiteSet.has(c))

      const hasDistinctComponent = compId != null && compId !== callSiteId

      const currentAttributes: Record<string, string> = {}
      for (const attr of Array.from(el.attributes)) {
        if (attr.name === "class") continue
        if (attr.name.startsWith("data-inspector-")) continue
        if (attr.name.startsWith("data-source-")) continue
        if (attr.name.startsWith("data-comp-")) continue
        currentAttributes[attr.name] = attr.value
      }

      const directText =
        el.children.length === 0 && (el.textContent ?? "").trim().length > 0
          ? el.textContent!.trim()
          : undefined

      const sel: InspectorSelection = {
        meta: {
          inspectorId: callSiteId,
          sourceFile: callSiteFile,
          sourceLine: callSiteLine,
          sourceColumn: callSiteCol,
          tagName: callSiteTag,
          componentName: null,
        },
        currentClassName,
        isDynamicClassName,
        currentAttributes,
        boundingRect: el.getBoundingClientRect(),
        computedStyles: captureComputedStyles(el),
        componentClasses,
        currentText: directText,
        componentMeta: hasDistinctComponent && compFile && compLine && compCol ? {
          inspectorId: compId!,
          sourceFile: compFile,
          sourceLine: parseInt(compLine, 10),
          sourceColumn: parseInt(compCol, 10),
          tagName: el.tagName.toLowerCase(),
          componentName: null,
        } : undefined,
      }

      exitInspect()

      if (isSandboxed) {
        const r = el.getBoundingClientRect()
        const msg: InspectorSelectMessage = {
          type: "inspector:select",
          selection: {
            ...sel,
            boundingRect: {
              x: r.x, y: r.y, width: r.width, height: r.height,
              top: r.top, right: r.right, bottom: r.bottom, left: r.left,
            },
          },
        }
        window.parent.postMessage(msg, "*")
      } else {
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

  // When selection clears, remove the outline stamp.
  // Running as an effect (not inline in onClose) ensures EditPanel's own
  // cleanup effect runs first and can still find the element by data-inspector-id.
  useEffect(() => {
    if (selection !== null) return
    const el = selectedElRef.current
    if (el) {
      el.removeAttribute("data-inspector-selected")
      selectedElRef.current = null
    }
  }, [selection])

  // Alt+I toggle when NOT in inspect mode (Escape is handled above when active)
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
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
          <path d="M13 13l6 6" />
        </svg>
      </button>
    </>
  )
}
