export default function Loading() {
  return (
    <div className="flex items-center justify-center py-24" role="status" aria-live="polite">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-brand-purple border-t-transparent" />
      <span className="sr-only">Loading…</span>
    </div>
  )
}
