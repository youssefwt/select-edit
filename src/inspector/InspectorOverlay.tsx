import type { HoverState } from "./useHighlight"

interface InspectorOverlayProps {
  hover: HoverState | null
}

// Pure visual layer — no event capture. Document-level listeners in InspectorRoot handle events.
export function InspectorOverlay({ hover }: InspectorOverlayProps) {
  if (!hover) return null

  const filename = hover.meta.sourceFile.split("/").at(-1) ?? ""

  return (
    <div
      style={{
        position: "fixed",
        zIndex: 9991,
        pointerEvents: "none",
        top: hover.rect.top,
        left: hover.rect.left,
        width: hover.rect.width,
        height: hover.rect.height,
        outline: "2px solid #3b82f6",
        outlineOffset: "1px",
        backgroundColor: "rgba(59,130,246,0.08)",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: "-1.375rem",
          left: 0,
          backgroundColor: "#3b82f6",
          color: "#fff",
          fontSize: "11px",
          lineHeight: "1.375rem",
          padding: "0 6px",
          borderRadius: "4px 4px 0 0",
          fontFamily: "monospace",
          whiteSpace: "nowrap",
        }}
      >
        {"<"}{hover.meta.tagName}{">"} {filename}:{hover.meta.sourceLine}
      </span>
    </div>
  )
}
