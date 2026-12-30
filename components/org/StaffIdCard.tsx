'use client'

import { useEffect, useState } from 'react'
import { Download, Loader2, RotateCw } from 'lucide-react'
import dgLogo from '@/app/DGlogo.png'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase/client'
import { POSITION_LABEL, safeAvatar, type Position } from '@/lib/org'
import {
  backSvg, frontSvg, ID_SIGNATURE_BUCKET, ID_SIGNATURE_FILE, svgDataUrl, svgToPng, toDataUrl,
  type CardAssets, type CardText,
} from '@/lib/idcard'

export interface IdCardInfo {
  name: string
  position: Position
  /** Optional printed title (e.g. "Director & C.T.O"); defaults to the position name. */
  title?: string | null
  squadName?: string | null
  unitName?: string | null
  staffNumber: string
  appointedOn?: string | null
  avatarUrl?: string | null
  canApprove?: boolean
}

const EMPTY: CardAssets = { logo: null, photo: null, signature: null }

let signatureCache: Promise<string | null> | null = null

/** Signed-in staff only: reads the signature from private storage (null if not set up). */
function loadSignature(): Promise<string | null> {
  if (!signatureCache) {
    signatureCache = (async () => {
      const { data, error } = await supabase.storage.from(ID_SIGNATURE_BUCKET).download(ID_SIGNATURE_FILE)
      if (error || !data) return null
      return await new Promise<string | null>(resolve => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(data)
      })
    })().catch(() => null)
  }
  return signatureCache
}

async function loadAssets(avatarUrl?: string | null): Promise<CardAssets> {
  const avatarSrc = safeAvatar(avatarUrl)
  const [logo, photo, signature] = await Promise.all([
    toDataUrl(dgLogo.src),
    avatarSrc ? toDataUrl(avatarSrc) : Promise.resolve(null),
    loadSignature(),
  ])
  return { logo, photo, signature }
}

/** Two-page portrait PDF (front, back) at real card size, 54 × 85.6 mm. */
async function downloadCard(text: CardText, assets: CardAssets) {
  const { jsPDF } = await import('jspdf')
  const W = 54
  const H = 85.6
  const [front, back] = await Promise.all([svgToPng(frontSvg(text, assets)), svgToPng(backSvg(assets))])
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [W, H] })
  doc.addImage(front, 'PNG', 0, 0, W, H)
  doc.addPage([W, H], 'portrait')
  doc.addImage(back, 'PNG', 0, 0, W, H)
  const safeName = text.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'staff'
  doc.save(`DGG-ID-${safeName}-${text.code}.pdf`)
}

export function StaffIdCard({ info, allowDownload = true }: { info: IdCardInfo; allowDownload?: boolean }) {
  const [assets, setAssets] = useState<CardAssets>(EMPTY)
  const [flipped, setFlipped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadAssets(info.avatarUrl).then(a => { if (live) setAssets(a) })
    return () => { live = false }
  }, [info.avatarUrl])

  const text: CardText = {
    name: info.name,
    role: info.title?.trim() || POSITION_LABEL[info.position],
    code: info.staffNumber,
  }
  const front = svgDataUrl(frontSvg(text, assets))
  const back = svgDataUrl(backSvg(assets))

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      await downloadCard(text, assets.logo ? assets : await loadAssets(info.avatarUrl))
    } catch {
      setError('Could not make the card. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const face = 'absolute inset-0 overflow-hidden rounded-[18px] shadow-lg ring-1 ring-black/5'

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setFlipped(f => !f)}
        className="group mx-auto block w-full max-w-[240px] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 rounded-[18px]"
        style={{ perspective: '1200px' }}
        aria-label={`Staff ID card for ${info.name}. Showing the ${flipped ? 'back' : 'front'}; press to flip.`}
      >
        <div
          className="relative w-full transition-transform duration-700"
          style={{
            aspectRatio: '54 / 85.6',
            transformStyle: 'preserve-3d',
            transform: flipped ? 'rotateY(180deg)' : 'none',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={front} alt="" className={face} style={{ backfaceVisibility: 'hidden' }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={back}
            alt=""
            className={face}
            style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
          />
        </div>
      </button>
      <div className="flex flex-col items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setFlipped(f => !f)} className="text-brand-purple">
          <RotateCw className="mr-2 h-4 w-4" />
          {flipped ? 'Show front' : 'Show back'}
        </Button>
        {allowDownload && (
          <Button onClick={download} disabled={busy} variant="outline" className="border-brand-purple text-brand-purple hover:bg-purple-50">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Download ID card (PDF)
          </Button>
        )}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </div>
    </div>
  )
}
