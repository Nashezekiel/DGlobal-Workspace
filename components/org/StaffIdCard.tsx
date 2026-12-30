'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Download, Loader2 } from 'lucide-react'
import dgLogo from '@/app/DGlogo.png'
import { Button } from '@/components/ui/button'
import { initials, POSITION_LABEL, safeAvatar, type Position } from '@/lib/org'

export interface IdCardInfo {
  name: string
  position: Position
  squadName?: string | null
  unitName?: string | null
  staffNumber: string
  appointedOn?: string | null
  avatarUrl?: string | null
  canApprove?: boolean
}

const PURPLE: [number, number, number] = [81, 45, 124]
const GOLD: [number, number, number] = [242, 180, 44]
const DARK: [number, number, number] = [31, 18, 48]

function formatDate(d?: string | null) {
  if (!d) return ''
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d))
}

async function toDataUrl(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise(resolve => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function imageFormat(dataUrl: string) {
  if (/^data:image\/png/i.test(dataUrl)) return 'PNG'
  if (/^data:image\/webp/i.test(dataUrl)) return 'WEBP'
  return 'JPEG'
}

/** Draws the ID card (front and back) as a credit-card-size PDF. */
async function downloadCard(info: IdCardInfo) {
  const { jsPDF } = await import('jspdf')
  const W = 85.6
  const H = 54
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [W, H] })
  const logo = await toDataUrl(dgLogo.src)
  const avatarSrc = safeAvatar(info.avatarUrl)
  const avatar = avatarSrc ? await toDataUrl(avatarSrc) : null

  // ---------- front ----------
  doc.setFillColor(255, 255, 255)
  doc.rect(0, 0, W, H, 'F')
  doc.setFillColor(...PURPLE)
  doc.rect(0, 0, W, 15, 'F')
  if (logo) {
    doc.setFillColor(255, 255, 255)
    doc.roundedRect(3.5, 2.5, 10, 10, 1.5, 1.5, 'F')
    doc.addImage(logo, imageFormat(logo), 4, 3, 9, 9)
  }
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.text('D-GLOBAL GROWTHFIELD', 16, 7.2)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(5.5)
  doc.setTextColor(...GOLD)
  doc.text('Inspired by Growth', 16, 10.8)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.5)
  doc.text('STAFF ID', W - 4, 8.8, { align: 'right' })

  // photo
  const px = 5, py = 19.5, ps = 21
  doc.setDrawColor(...GOLD)
  doc.setLineWidth(0.8)
  let photoDone = false
  if (avatar) {
    try {
      doc.addImage(avatar, imageFormat(avatar), px, py, ps, ps)
      doc.roundedRect(px, py, ps, ps, 2, 2, 'S')
      photoDone = true
    } catch {
      photoDone = false
    }
  }
  if (!photoDone) {
    doc.setFillColor(237, 231, 246)
    doc.roundedRect(px, py, ps, ps, 2, 2, 'FD')
    doc.setTextColor(...PURPLE)
    doc.setFontSize(16)
    doc.text(initials(info.name), px + ps / 2, py + ps / 2 + 2, { align: 'center' })
  }

  // details
  const x = 30
  doc.setTextColor(...DARK)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(info.name.length > 22 ? 9 : 10.5)
  doc.text(info.name, x, 23.5, { maxWidth: W - x - 4 })

  const label = POSITION_LABEL[info.position].toUpperCase()
  doc.setFontSize(5.8)
  const pillW = doc.getTextWidth(label) + 4
  doc.setFillColor(...GOLD)
  doc.roundedRect(x, 26, pillW, 4.2, 2, 2, 'F')
  doc.setTextColor(...PURPLE)
  doc.text(label, x + 2, 28.9)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.2)
  doc.setTextColor(90, 90, 100)
  const team = [info.squadName, info.unitName].filter(Boolean).join(' · ')
  if (team) doc.text(team, x, 34, { maxWidth: W - x - 4 })

  doc.setFont('courier', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...PURPLE)
  doc.text(info.staffNumber, x, 40)
  if (info.appointedOn) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.2)
    doc.setTextColor(120, 120, 130)
    doc.text(`Since ${formatDate(info.appointedOn)}`, x, 43.5)
  }

  doc.setFillColor(...GOLD)
  doc.rect(0, H - 5, W, 5, 'F')
  doc.setTextColor(...PURPLE)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(5.5)
  doc.text('www.dglobalgrowthfield.com', W / 2, H - 1.8, { align: 'center' })

  // ---------- back ----------
  doc.addPage([W, H], 'landscape')
  doc.setFillColor(...PURPLE)
  doc.rect(0, 0, W, H, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.text('D-Global Growthfield Limited', W / 2, 10, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(5.6)
  const lines = [
    'This card identifies the holder as part of the DGG team.',
    'It remains the property of D-Global Growthfield Limited.',
    'If found, please return it to any DGG office or contact us',
    'through www.dglobalgrowthfield.com.',
  ]
  lines.forEach((l, i) => doc.text(l, W / 2, 17 + i * 3.6, { align: 'center' }))
  doc.setTextColor(...GOLD)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(5.2)
  doc.text('Member  >  Squad Leader  >  Operational Manager  >  Directorate  >  CEO', W / 2, 36, { align: 'center' })
  doc.setDrawColor(...GOLD)
  doc.setLineWidth(0.3)
  doc.line(18, 46, W - 18, 46)
  doc.setTextColor(220, 210, 235)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(5)
  doc.text('Holder signature', W / 2, 49, { align: 'center' })

  const safeName = info.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'staff'
  doc.save(`DGG-ID-${safeName}-${info.staffNumber}.pdf`)
}

export function StaffIdCard({ info, allowDownload = true }: { info: IdCardInfo; allowDownload?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const avatar = safeAvatar(info.avatarUrl)
  const team = [info.squadName, info.unitName].filter(Boolean).join(' · ')

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      await downloadCard(info)
    } catch {
      setError('Could not make the card. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <div
        className="relative mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border border-purple-100 bg-white shadow-lg"
        style={{ aspectRatio: '85.6 / 54' }}
        aria-label={`Staff ID card for ${info.name}`}
      >
        <div className="flex h-[28%] items-center gap-2 bg-brand-purple px-3">
          <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-md bg-white">
            <Image src={dgLogo} alt="" width={28} height={28} className="h-7 w-7 object-contain" />
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[11px] font-extrabold tracking-wide text-white">D-GLOBAL GROWTHFIELD</p>
            <p className="text-[9px] italic text-brand-gold">Inspired by Growth</p>
          </div>
          <span className="text-[10px] font-bold tracking-widest text-brand-gold">STAFF ID</span>
        </div>
        <div className="flex h-[62%] items-center gap-3 px-3">
          <div className="flex h-[72%] aspect-square shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 border-brand-gold bg-purple-50">
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-xl font-bold text-brand-purple">{initials(info.name)}</span>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate text-[15px] font-bold leading-tight text-gray-900">{info.name}</p>
            <span className="inline-block rounded-full bg-brand-gold px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-brand-purple">
              {POSITION_LABEL[info.position]}
            </span>
            {team && <p className="truncate text-[10px] text-gray-500">{team}</p>}
            <p className="font-mono text-[12px] font-bold text-brand-purple">{info.staffNumber}</p>
          </div>
        </div>
        <div className="flex h-[10%] items-center justify-center bg-brand-gold">
          <span className="text-[9px] font-bold text-brand-purple">www.dglobalgrowthfield.com</span>
        </div>
      </div>
      {allowDownload && (
        <div className="flex flex-col items-center gap-1">
          <Button onClick={download} disabled={busy} variant="outline" className="border-brand-purple text-brand-purple hover:bg-purple-50">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Download ID card (PDF)
          </Button>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  )
}
