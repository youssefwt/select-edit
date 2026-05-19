import { useState, useEffect, useRef } from "react"
import { Dialog } from "@base-ui/react/dialog"
import { ClassChip } from "./ClassChip"
import { cn } from "@/lib/utils"
import type { ComputedStyles, InspectorSelection, UpdatePayload } from "./types"

// ─── Helpers ────────────────────────────────────────────────────────────────

const _cvs = document.createElement("canvas")
_cvs.width = _cvs.height = 1
const _ctx = _cvs.getContext("2d")!

function anyColorToHex(color: string): string {
  _ctx.clearRect(0, 0, 1, 1)
  _ctx.fillStyle = color
  _ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = _ctx.getImageData(0, 0, 1, 1).data
  if (a === 0) return "transparent"
  return "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")
}

function basename(p: string) {
  return p.split("/").pop() ?? p
}

const SPACING: Record<string, string> = {
  "0px": "0", "1px": "px", "2px": "0.5", "4px": "1", "6px": "1.5",
  "8px": "2", "10px": "2.5", "12px": "3", "14px": "3.5", "16px": "4",
  "20px": "5", "24px": "6", "28px": "7", "32px": "8", "36px": "9",
  "40px": "10", "44px": "11", "48px": "12", "56px": "14", "64px": "16",
  "80px": "20", "96px": "24",
}

const FONT_SIZES: Record<string, string> = {
  "12px": "xs", "14px": "sm", "16px": "base", "18px": "lg",
  "20px": "xl", "24px": "2xl", "30px": "3xl", "36px": "4xl", "48px": "5xl",
}

const FONT_WEIGHTS: Record<string, string> = {
  "100": "thin", "200": "extralight", "300": "light", "400": "normal",
  "500": "medium", "600": "semibold", "700": "bold", "800": "extrabold", "900": "black",
}

function toClass(property: keyof ComputedStyles, value: string): string {
  const v = value.trim()
  if (!v) return ""
  const sp = SPACING[v]
  switch (property) {
    case "display": {
      const map: Record<string, string> = {
        block: "block", flex: "flex", grid: "grid", inline: "inline",
        "inline-flex": "inline-flex", "inline-grid": "inline-grid", none: "hidden",
      }
      return map[v] ?? v
    }
    case "paddingTop":    return `pt-${sp ?? "[" + v + "]"}`
    case "paddingRight":  return `pr-${sp ?? "[" + v + "]"}`
    case "paddingBottom": return `pb-${sp ?? "[" + v + "]"}`
    case "paddingLeft":   return `pl-${sp ?? "[" + v + "]"}`
    case "marginTop":    return `mt-${sp ?? "[" + v + "]"}`
    case "marginRight":  return `mr-${sp ?? "[" + v + "]"}`
    case "marginBottom": return `mb-${sp ?? "[" + v + "]"}`
    case "marginLeft":   return `ml-${sp ?? "[" + v + "]"}`
    case "gap":    return `gap-${sp ?? "[" + v + "]"}`
    case "width":  return v === "auto" ? "w-auto" : v === "100%" ? "w-full" : `w-[${v}]`
    case "height": return v === "auto" ? "h-auto" : v === "100%" ? "h-full" : `h-[${v}]`
    case "fontSize":   return `text-${FONT_SIZES[v] ?? "[" + v + "]"}`
    case "fontWeight": return `font-${FONT_WEIGHTS[v] ?? "[" + v + "]"}`
    case "color":           return `text-[${v}]`
    case "backgroundColor":
      return v === "transparent" || v === "rgba(0, 0, 0, 0)"
        ? "bg-transparent"
        : `bg-[${v}]`
    case "borderRadius": {
      if (v === "0px") return "rounded-none"
      if (v === "9999px" || v === "50%") return "rounded-full"
      const bMap: Record<string, string> = {
        "2px": "sm", "4px": "md", "6px": "lg", "8px": "xl",
        "12px": "2xl", "16px": "3xl", "24px": "full",
      }
      return `rounded${bMap[v] ? "-" + bMap[v] : "-[" + v + "]"}`
    }
    case "opacity": {
      const pct = Math.round(parseFloat(v) * 100)
      const std = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]
      return std.includes(pct) ? `opacity-${pct}` : `opacity-[${v}]`
    }
    default: return ""
  }
}

const CONFLICTS: Partial<Record<keyof ComputedStyles, RegExp[]>> = {
  display: [/^(block|flex|grid|inline$|inline-flex|inline-grid|hidden|contents|table$|flow-root)$/],
  paddingTop:    [/^p-/, /^py-/, /^pt-/],
  paddingRight:  [/^p-/, /^px-/, /^pr-/],
  paddingBottom: [/^p-/, /^py-/, /^pb-/],
  paddingLeft:   [/^p-/, /^px-/, /^pl-/],
  marginTop:    [/^-?m-/, /^my-/, /^mt-/],
  marginRight:  [/^-?m-/, /^mx-/, /^mr-/],
  marginBottom: [/^-?m-/, /^my-/, /^mb-/],
  marginLeft:   [/^-?m-/, /^mx-/, /^ml-/],
  gap:          [/^gap-/],
  width:        [/^w-/],
  height:       [/^h-/],
  fontSize:     [/^text-(xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl|\[)/],
  fontWeight:   [/^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[)/],
  color:        [/^text-\[/],
  backgroundColor: [/^bg-(?!(opacity-|gradient-|blend-|clip-))/],
  borderRadius: [/^rounded/],
  opacity:      [/^opacity-/],
}

function mergeStyleChanges(
  classes: string[],
  initial: ComputedStyles,
  current: ComputedStyles,
): string[] {
  let result = [...classes]
  for (const key of Object.keys(current) as (keyof ComputedStyles)[]) {
    if (current[key] === initial[key]) continue
    const patterns = CONFLICTS[key] ?? []
    result = result.filter((cls) => !patterns.some((p) => p.test(cls)))
    const newCls = toClass(key, current[key])
    if (newCls) result.push(newCls)
  }
  return result
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function StyleInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-muted-foreground">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(
          "flex-1 rounded border border-border bg-muted px-2 py-1",
          "text-xs font-mono text-foreground placeholder:text-muted-foreground",
          "outline-none focus:ring-1 focus:ring-ring",
        )}
      />
    </div>
  )
}

function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  const hex = value.startsWith("#") ? value : anyColorToHex(value)
  const isTransparent = value === "transparent" || value === "rgba(0, 0, 0, 0)"
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-muted-foreground">{label}</span>
      {isTransparent ? (
        <span className="text-xs text-muted-foreground italic">transparent</span>
      ) : (
        <>
          <input
            type="color"
            value={hex}
            onChange={(e) => onChange(e.target.value)}
            className="h-6 w-6 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0"
          />
          <input
            type="text"
            value={hex}
            onChange={(e) => onChange(e.target.value)}
            className={cn(
              "flex-1 rounded border border-border bg-muted px-2 py-1",
              "text-xs font-mono text-foreground",
              "outline-none focus:ring-1 focus:ring-ring",
            )}
          />
        </>
      )}
    </div>
  )
}

function SelectInput({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "flex-1 rounded border border-border bg-muted px-2 py-1",
          "text-xs text-foreground",
          "outline-none focus:ring-1 focus:ring-ring",
        )}
      >
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </div>
  )
}

function SpacingGrid({
  label,
  top, right, bottom, left,
  onChange,
}: {
  label: string
  top: string; right: string; bottom: string; left: string
  onChange: (side: "top" | "right" | "bottom" | "left", v: string) => void
}) {
  const inp = (side: "top" | "right" | "bottom" | "left", val: string) => (
    <div className="flex flex-col items-center gap-0.5">
      <span className="text-[10px] text-muted-foreground uppercase">{side[0]}</span>
      <input
        type="text"
        value={val}
        onChange={(e) => onChange(side, e.target.value)}
        className={cn(
          "w-14 rounded border border-border bg-muted px-1.5 py-1 text-center",
          "text-xs font-mono text-foreground",
          "outline-none focus:ring-1 focus:ring-ring",
        )}
      />
    </div>
  )
  return (
    <div className="space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex gap-2">
        {inp("top", top)}
        {inp("right", right)}
        {inp("bottom", bottom)}
        {inp("left", left)}
      </div>
    </div>
  )
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
      {children}
    </h3>
  )
}

// ─── Main component ──────────────────────────────────────────────────────────

interface EditPanelProps {
  selection: InspectorSelection | null
  onClose: () => void
}

const DISPLAY_OPTIONS = ["block", "flex", "grid", "inline", "inline-flex", "inline-grid", "none"]

export function EditPanel({ selection, onClose }: EditPanelProps) {
  const [classes, setClasses] = useState<string[]>([])
  const [newClassInput, setNewClassInput] = useState("")
  const [styleValues, setStyleValues] = useState<ComputedStyles | null>(null)
  const [initialStyles, setInitialStyles] = useState<ComputedStyles | null>(null)
  const [textValue, setTextValue] = useState("")
  const [initialText, setInitialText] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const domSnapshot = useRef<{ className: string; inlineStyle: string; text: string | null; componentClasses: string[] } | null>(null)

  useEffect(() => {
    if (!selection) return
    setClasses(
      selection.currentClassName
        .split(/\s+/)
        .filter((c) => c.length > 0),
    )
    setNewClassInput("")
    setTextValue(selection.currentText ?? "")
    setInitialText(selection.currentText)
    setError(null)

    const cs = selection.computedStyles
    // Convert rgb colors to hex for color pickers
    const init: ComputedStyles = {
      ...cs,
      color: anyColorToHex(cs.color),
      backgroundColor: cs.backgroundColor === "rgba(0, 0, 0, 0)"
        ? "transparent"
        : anyColorToHex(cs.backgroundColor),
    }
    setStyleValues(init)
    setInitialStyles(init)

    // Snapshot original DOM state for live preview reverting
    const el = document.querySelector(`[data-inspector-id="${selection.meta.inspectorId}"]`) as HTMLElement | null
    if (el) {
      const sourceSet = new Set(selection.currentClassName.split(/\s+/).filter(Boolean))
      const allClasses = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)
      domSnapshot.current = {
        className: el.getAttribute("class") ?? "",
        inlineStyle: el.getAttribute("style") ?? "",
        text: el.children.length === 0 ? (el.textContent ?? "") : null,
        componentClasses: allClasses.filter((c) => !sourceSet.has(c)),
      }
    }

    return () => {
      // Revert DOM preview when the panel closes
      const snap = domSnapshot.current
      if (!snap) return
      const target = document.querySelector(`[data-inspector-id="${selection.meta.inspectorId}"]`) as HTMLElement | null
      if (target) {
        target.setAttribute("class", snap.className)
        if (snap.inlineStyle) target.setAttribute("style", snap.inlineStyle)
        else target.removeAttribute("style")
        if (snap.text !== null) target.textContent = snap.text
      }
      domSnapshot.current = null
    }
  }, [selection])

  // Live DOM preview — style changes as inline styles, class chip edits via class attr
  useEffect(() => {
    if (!selection || !styleValues || !initialStyles || !domSnapshot.current) return
    const el = document.querySelector(`[data-inspector-id="${selection.meta.inspectorId}"]`) as HTMLElement | null
    if (!el) return

    // Apply changed ComputedStyles values as inline styles so Tailwind CSS gaps don't matter
    const cssKeys: (keyof ComputedStyles)[] = [
      "display", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
      "marginTop", "marginRight", "marginBottom", "marginLeft", "gap",
      "width", "height", "fontSize", "fontWeight", "color", "backgroundColor",
      "borderRadius", "opacity",
    ]
    for (const key of cssKeys) {
      if (styleValues[key] !== initialStyles[key]) {
        el.style[key as unknown as number] = styleValues[key]
      } else {
        el.style[key as unknown as number] = ""
      }
    }

    // Class chip add/remove — update class attr (these classes already have Tailwind CSS)
    const { componentClasses } = domSnapshot.current
    el.setAttribute("class", [...classes, ...componentClasses].join(" "))

    if (domSnapshot.current.text !== null) el.textContent = textValue
  }, [classes, styleValues, textValue, selection, initialStyles])

  const setStyle = (key: keyof ComputedStyles, val: string) => {
    setStyleValues((prev) => prev ? { ...prev, [key]: val } : prev)
  }

  const handleRemoveClass = (cls: string) => {
    setClasses((prev) => prev.filter((c) => c !== cls))
  }

  const handleAddClass = () => {
    const tokens = newClassInput.trim().split(/\s+/).filter(Boolean)
    if (!tokens.length) return
    setClasses((prev) => {
      const existing = new Set(prev)
      return [...prev, ...tokens.filter((t) => !existing.has(t))]
    })
    setNewClassInput("")
  }

  const handleApply = async () => {
    if (!selection || !styleValues || !initialStyles) return
    setSaving(true)
    setError(null)

    const merged = mergeStyleChanges(classes, initialStyles, styleValues)

    const payload: UpdatePayload = {
      sourceFile: selection.meta.sourceFile,
      inspectorId: selection.meta.inspectorId,
      newClassName: merged.join(" "),
      newText: initialText !== undefined && textValue !== initialText ? textValue : undefined,
    }

    try {
      const res = await fetch("/api/inspector/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok || data.error) throw new Error(data.error ?? "Update failed")
      setTimeout(onClose, 300)
    } catch (err) {
      setError(String(err))
    } finally {
      setSaving(false)
    }
  }

  const sv = styleValues

  return (
    <Dialog.Root
      open={!!selection}
      onOpenChange={(open) => { if (!open) onClose() }}
    >
      <Dialog.Portal>
        {/* No backdrop blur — just a faint scrim that doesn't obscure the app */}
        <Dialog.Backdrop className="fixed inset-0 z-[9994] bg-black/10" />

        <Dialog.Popup
          style={{ zIndex: 9995 }}
          className="fixed right-0 top-0 h-full w-80 bg-background border-l border-border flex flex-col shadow-2xl outline-none"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3 shrink-0">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-sm font-semibold text-foreground">
                {selection ? basename(selection.meta.sourceFile) : ""}
              </Dialog.Title>
              <p className="mt-0.5 text-xs text-muted-foreground font-mono">
                {selection
                  ? `line ${selection.meta.sourceLine} · <${selection.meta.tagName}>`
                  : ""}
              </p>
            </div>
            <Dialog.Close
              className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-label="Close"
            >
              ✕
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">

            {/* ── Layout ── */}
            <div className="space-y-2">
              <SectionHeader>Layout</SectionHeader>
              {sv && (
                <SelectInput
                  label="Display"
                  value={sv.display}
                  options={DISPLAY_OPTIONS}
                  onChange={(v) => setStyle("display", v)}
                />
              )}
              {sv && sv.display.includes("flex") || sv?.display.includes("grid") ? (
                <StyleInput
                  label="Gap"
                  value={sv?.gap ?? ""}
                  onChange={(v) => setStyle("gap", v)}
                  placeholder="e.g. 8px"
                />
              ) : null}
            </div>

            {/* ── Spacing ── */}
            {sv && (
              <div className="space-y-3">
                <SectionHeader>Spacing</SectionHeader>
                <SpacingGrid
                  label="Padding"
                  top={sv.paddingTop}
                  right={sv.paddingRight}
                  bottom={sv.paddingBottom}
                  left={sv.paddingLeft}
                  onChange={(side, v) => {
                    const key = ("padding" + side[0].toUpperCase() + side.slice(1)) as keyof ComputedStyles
                    setStyle(key, v)
                  }}
                />
                <SpacingGrid
                  label="Margin"
                  top={sv.marginTop}
                  right={sv.marginRight}
                  bottom={sv.marginBottom}
                  left={sv.marginLeft}
                  onChange={(side, v) => {
                    const key = ("margin" + side[0].toUpperCase() + side.slice(1)) as keyof ComputedStyles
                    setStyle(key, v)
                  }}
                />
              </div>
            )}

            {/* ── Sizing ── */}
            {sv && (
              <div className="space-y-2">
                <SectionHeader>Sizing</SectionHeader>
                <StyleInput label="Width"  value={sv.width}  onChange={(v) => setStyle("width", v)}  placeholder="e.g. 100px, auto" />
                <StyleInput label="Height" value={sv.height} onChange={(v) => setStyle("height", v)} placeholder="e.g. 40px, auto" />
              </div>
            )}

            {/* ── Typography ── */}
            {sv && (
              <div className="space-y-2">
                <SectionHeader>Typography</SectionHeader>
                <StyleInput label="Font Size"   value={sv.fontSize}   onChange={(v) => setStyle("fontSize", v)}   placeholder="e.g. 16px" />
                <StyleInput label="Font Weight" value={sv.fontWeight} onChange={(v) => setStyle("fontWeight", v)} placeholder="e.g. 400, 700" />
                <ColorInput label="Text Color"  value={sv.color}      onChange={(v) => setStyle("color", v)} />
              </div>
            )}

            {/* ── Background ── */}
            {sv && (
              <div className="space-y-2">
                <SectionHeader>Background</SectionHeader>
                <ColorInput label="Color" value={sv.backgroundColor} onChange={(v) => setStyle("backgroundColor", v)} />
              </div>
            )}

            {/* ── Border ── */}
            {sv && (
              <div className="space-y-2">
                <SectionHeader>Border</SectionHeader>
                <StyleInput label="Radius" value={sv.borderRadius} onChange={(v) => setStyle("borderRadius", v)} placeholder="e.g. 8px, 50%" />
              </div>
            )}

            {/* ── Opacity ── */}
            {sv && (
              <div className="space-y-2">
                <SectionHeader>Opacity</SectionHeader>
                <StyleInput label="Opacity" value={sv.opacity} onChange={(v) => setStyle("opacity", v)} placeholder="0 – 1" />
              </div>
            )}

            {/* ── Content ── */}
            {selection?.currentText !== undefined && (
              <div className="space-y-2">
                <SectionHeader>Content</SectionHeader>
                <textarea
                  value={textValue}
                  onChange={(e) => setTextValue(e.target.value)}
                  rows={2}
                  className={cn(
                    "w-full rounded border border-border bg-muted px-2.5 py-2",
                    "text-xs font-mono text-foreground placeholder:text-muted-foreground",
                    "outline-none focus:ring-1 focus:ring-ring resize-none",
                  )}
                />
              </div>
            )}

            {/* ── Component classes ── */}
            {selection && selection.componentClasses.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-baseline gap-1.5">
                  <SectionHeader>Component classes</SectionHeader>
                  {selection.componentMeta && (
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {basename(selection.componentMeta.sourceFile)}:{selection.componentMeta.sourceLine}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Click any class to copy it into the call-site section where you can edit or override it.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selection.componentClasses.map((cls) => {
                    const alreadyOverriding = classes.includes(cls)
                    return (
                      <button
                        key={cls}
                        type="button"
                        disabled={alreadyOverriding}
                        onClick={() => {
                          if (!alreadyOverriding) setClasses((prev) => [...prev, cls])
                        }}
                        title={alreadyOverriding ? "Already in call-site classes" : `Copy "${cls}" to call-site classes`}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-1.5 py-0.5",
                          "text-xs font-mono border transition-colors",
                          alreadyOverriding
                            ? "bg-muted text-muted-foreground border-border opacity-40 cursor-default"
                            : "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800 dark:hover:bg-blue-900 cursor-pointer",
                        )}
                      >
                        {cls}
                        {!alreadyOverriding && (
                          <span className="text-[10px] opacity-60">↑</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* ── Call-site classes ── */}
            <div className="space-y-2">
              <div className="flex items-baseline gap-1.5">
                <SectionHeader>Call-site classes</SectionHeader>
                <span className="text-[10px] text-muted-foreground font-mono">
                  {selection ? basename(selection.meta.sourceFile) : ""}:{selection?.meta.sourceLine}
                </span>
              </div>

              {selection?.isDynamicClassName ? (
                <div className={cn(
                  "rounded border border-amber-200 bg-amber-50 px-3 py-2",
                  "dark:border-amber-800 dark:bg-amber-950",
                )}>
                  <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    Dynamic className detected
                  </p>
                  <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-500">
                    This element uses <code className="font-mono">cn()</code> or{" "}
                    <code className="font-mono">cva()</code>. Edit the source file directly
                    to change its classes. Computed classes shown for reference only.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(selection.computedStyles
                      ? ([] as string[]) /* already shown via style form */
                      : ([] as string[])
                    ).concat(
                      /* show the merged DOM classes read-only */
                      (document.querySelector(`[data-inspector-id="${selection.meta.inspectorId}"]`)
                        ?.getAttribute("class") ?? "")
                        .split(/\s+/)
                        .filter(Boolean),
                    ).map((cls) => (
                      <span
                        key={cls}
                        className="inline-flex rounded bg-muted px-1.5 py-0.5 text-xs font-mono text-muted-foreground border border-border"
                      >
                        {cls}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5 min-h-8">
                    {classes.length > 0 ? (
                      classes.map((cls) => (
                        <ClassChip key={cls} cls={cls} onRemove={handleRemoveClass} />
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground italic">No classes</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newClassInput}
                      onChange={(e) => setNewClassInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddClass() } }}
                      placeholder="Add class…"
                      className={cn(
                        "flex-1 rounded border border-border bg-muted px-2.5 py-1.5",
                        "text-xs font-mono text-foreground placeholder:text-muted-foreground",
                        "outline-none focus:ring-1 focus:ring-ring",
                      )}
                    />
                    <button
                      type="button"
                      onClick={handleAddClass}
                      disabled={!newClassInput.trim()}
                      className={cn(
                        "rounded px-2.5 py-1.5 text-xs font-medium border border-border bg-muted",
                        "hover:bg-primary hover:text-primary-foreground hover:border-primary",
                        "disabled:opacity-40 disabled:cursor-not-allowed transition-colors",
                      )}
                    >
                      Add
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* ── Attributes (read-only) ── */}
            {selection && Object.keys(selection.currentAttributes).length > 0 && (
              <div className="space-y-2">
                <SectionHeader>Attributes</SectionHeader>
                <ul className="space-y-1">
                  {Object.entries(selection.currentAttributes).map(([k, v]) => (
                    <li key={k} className="flex gap-2 text-xs">
                      <span className="font-mono text-muted-foreground shrink-0">{k}:</span>
                      <span className="font-mono text-foreground break-all">{v}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-border px-4 py-3 shrink-0 space-y-2">
            {error && <p className="text-xs text-destructive break-words">{error}</p>}
            <div className="flex gap-2 justify-end">
              <Dialog.Close
                className={cn(
                  "rounded px-3 py-1.5 text-xs font-medium border border-border bg-muted",
                  "text-muted-foreground hover:text-foreground transition-colors",
                )}
              >
                Cancel
              </Dialog.Close>
              <button
                type="button"
                onClick={handleApply}
                disabled={saving || !!selection?.isDynamicClassName}
                title={selection?.isDynamicClassName ? "Cannot apply: dynamic className" : undefined}
                className={cn(
                  "rounded px-3 py-1.5 text-xs font-medium",
                  "bg-primary text-primary-foreground",
                  "hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity",
                )}
              >
                {saving ? "Applying…" : "Apply"}
              </button>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
