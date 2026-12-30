import { supabase } from '@/lib/supabase/client'

const BUCKET = 'avatars'

/**
 * Saves a newly picked photo (a data: URL from the cropper) as a file in
 * storage and returns its public link. Anything that is already a link is
 * returned unchanged. If storage is not available the original value is
 * returned, so saving a profile never fails because of the photo.
 */
export async function storeAvatar(userId: string, value: string): Promise<string> {
  const match = /^data:(image\/(png|jpeg|webp));base64,(.+)$/i.exec(value)
  if (!match) return value
  try {
    const type = match[1].toLowerCase()
    const ext = match[2].toLowerCase() === 'jpeg' ? 'jpg' : match[2].toLowerCase()
    const bytes = Uint8Array.from(atob(match[3]), c => c.charCodeAt(0))
    const path = `${userId}/avatar-${Date.now()}.${ext}`

    const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
      contentType: type,
      cacheControl: '31536000',
      upsert: false,
    })
    if (error) return value

    // Tidy up older photos of this person (best effort).
    const { data: old } = await supabase.storage.from(BUCKET).list(userId, { limit: 100 })
    const stale = (old || []).map(f => `${userId}/${f.name}`).filter(p => p !== path)
    if (stale.length) await supabase.storage.from(BUCKET).remove(stale)

    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
  } catch {
    return value
  }
}
