import { cn } from "@/lib/utils"

interface ClassChipProps {
  cls: string
  onRemove: (cls: string) => void
}

export function ClassChip({ cls, onRemove }: ClassChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-mono",
        "bg-muted text-muted-foreground border border-border"
      )}
    >
      {cls}
      <button
        type="button"
        onClick={() => onRemove(cls)}
        className="hover:text-destructive transition-colors leading-none"
        aria-label={`Remove ${cls}`}
      >
        ×
      </button>
    </span>
  )
}
