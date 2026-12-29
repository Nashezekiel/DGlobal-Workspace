export interface SubmissionContent {
  note?: string
  link?: string
  image?: string
}

/** Returns the URL only if it is a plain http(s) link. Blocks javascript:, data:, etc. */
export function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

/** Allows https images or inline raster images (png/jpeg/gif/webp) only. */
export function safeImageSrc(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) return trimmed
  const url = safeHttpUrl(trimmed)
  return url && url.startsWith('https:') ? url : undefined
}

/**
 * Parses a submission's stored content (JSON `{ note, link, image }` or legacy plain text)
 * and strips any link or image that is not safe to render.
 */
export function parseSubmissionContent(raw: string | null | undefined): SubmissionContent {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'object' && parsed !== null) {
      const p = parsed as Record<string, unknown>
      return {
        note: typeof p.note === 'string' ? p.note : undefined,
        link: safeHttpUrl(p.link),
        image: safeImageSrc(p.image),
      }
    }
  } catch {
    // legacy plain-text submission
  }
  return { note: String(raw) }
}
