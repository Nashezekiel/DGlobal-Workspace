// DGG staff ID card (portrait CR80, 54 × 85.6 mm), drawn as SVG so the screen
// preview and the printed PDF look exactly the same.

export const ID_OFFICE_LINE_1 = 'Office 5, Silver Cross Plaza, M.K.O Abiola way,'
export const ID_OFFICE_LINE_2 = 'Abẹ́òkúta, Nigeria 110100'
export const ID_PHONE = '+2349124923196'
/**
 * The authorised signature lives in the private storage bucket "private-assets"
 * (signed-in staff only). It is never kept in this public code repository.
 */
export const ID_SIGNATURE_BUCKET = 'private-assets'
export const ID_SIGNATURE_FILE = 'id/signature.png'

const PURPLE = '#512d7c'
const PURPLE_LIGHT = '#6a3d9e'
const PURPLE_DEEP = '#33194f'
const GOLD = '#f2b42c'
const BLUE = PURPLE
const INK = PURPLE_DEEP

export const CARD_W = 540
export const CARD_H = 856

export interface CardAssets {
  logo: string | null
  photo: string | null
  signature: string | null
}

export interface CardText {
  name: string
  role: string
  code: string
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** "Scorefield Bello" -> ["Scorefield", "BELLO"] (surname in capitals, as on the printed card). */
export function cardName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return full.trim()
  const last = parts.pop()!
  return `${parts.join(' ')} ${last.toUpperCase()}`
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?'
}

function logoBlock(x: number, y: number, scale: number, logo: string | null, opacity = 1) {
  const s = scale
  return `
  <g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}">
    ${logo ? `<image href="${logo}" x="0" y="0" width="70" height="70" preserveAspectRatio="xMidYMid meet"/>` : ''}
    <text x="78" y="34" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="30" fill="${INK}" letter-spacing="0.5">D-GLOBAL</text>
    <text x="80" y="56" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="17" fill="${BLUE}" letter-spacing="2">GROWTHFIELD</text>
    <text x="118" y="70" font-family="Arial, Helvetica, sans-serif" font-style="italic" font-weight="700" font-size="9" fill="${INK}">...INSPIRED BY GROWTH</text>
  </g>`
}

export function frontSvg(t: CardText, a: CardAssets): string {
  const name = cardName(t.name)
  const nameSize = Math.min(40, Math.floor(430 / (name.length * 0.56)))
  const role = t.role
  const roleSize = Math.min(26, Math.floor(300 / (role.length * 0.5)))
  const roleW = Math.min(440, Math.max(220, role.length * roleSize * 0.52 + 70))
  const serif = 'Georgia, Times New Roman, Times, serif'
  const cx = 270, cy = 372, r = 116
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <defs>
    <clipPath id="card"><rect width="${CARD_W}" height="${CARD_H}" rx="28"/></clipPath>
    <clipPath id="photo"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
    <linearGradient id="hero" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${PURPLE_LIGHT}"/>
      <stop offset="1" stop-color="${PURPLE_DEEP}"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#f7c95a"/>
      <stop offset="0.5" stop-color="${GOLD}"/>
      <stop offset="1" stop-color="#d99a16"/>
    </linearGradient>
    <pattern id="lines" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="22" stroke="#ffffff" stroke-width="1.2" opacity="0.07"/>
    </pattern>
  </defs>
  <g clip-path="url(#card)">
    <rect width="${CARD_W}" height="${CARD_H}" fill="#ffffff"/>

    <!-- logo, free-standing -->
    ${logoBlock(140, 30, 1.02, a.logo)}
    <text x="270" y="140" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="13" fill="${PURPLE}" letter-spacing="5">STAFF IDENTITY CARD</text>

    <!-- purple hero band with gold edge -->
    <path d="M0 196 C 150 160 390 160 ${CARD_W} 196 V520 C 390 556 150 556 0 520 Z" fill="url(#hero)"/>
    <path d="M0 196 C 150 160 390 160 ${CARD_W} 196 V520 C 390 556 150 556 0 520 Z" fill="url(#lines)"/>
    <path d="M0 528 C 150 566 390 566 ${CARD_W} 528" fill="none" stroke="url(#gold)" stroke-width="7"/>
    <path d="M0 188 C 150 150 390 150 ${CARD_W} 188" fill="none" stroke="url(#gold)" stroke-width="4"/>

    <!-- photo -->
    <circle cx="${cx}" cy="${cy}" r="${r + 16}" fill="url(#gold)"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 7}" fill="#ffffff"/>
    ${a.photo
      ? `<image href="${a.photo}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#photo)"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#efe9f6"/><text x="${cx}" y="${cy + 26}" text-anchor="middle" font-family="${serif}" font-weight="700" font-size="76" fill="${PURPLE}">${esc(initials(t.name))}</text>`}

    <!-- name, role, staff number -->
    <text x="270" y="${628 - (40 - nameSize) / 3}" text-anchor="middle" font-family="${serif}" font-weight="700" font-size="${nameSize}" fill="${PURPLE_DEEP}">${esc(name)}</text>
    <rect x="${270 - roleW / 2}" y="652" width="${roleW}" height="48" rx="24" fill="url(#gold)"/>
    <text x="270" y="${685 - (26 - roleSize) / 3}" text-anchor="middle" font-family="${serif}" font-style="italic" font-weight="700" font-size="${roleSize}" fill="${PURPLE_DEEP}">${esc(role)}</text>
    <text x="270" y="746" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="12" fill="#8a7a9e" letter-spacing="4">STAFF NO.</text>
    <text x="270" y="776" text-anchor="middle" font-family="Courier New, Courier, monospace" font-weight="700" font-size="26" fill="${PURPLE}" letter-spacing="4">${esc(t.code)}</text>

    <!-- footer -->
    <path d="M0 818 C 150 798 390 798 ${CARD_W} 818 V${CARD_H} H0 Z" fill="${PURPLE}"/>
    <path d="M0 812 C 150 792 390 792 ${CARD_W} 812" fill="none" stroke="url(#gold)" stroke-width="3"/>
    <text x="270" y="843" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="13" fill="${GOLD}" letter-spacing="2">www.dglobalgrowthfield.com</text>
  </g>
</svg>`
}

export function backSvg(a: CardAssets): string {
  const serif = 'Times New Roman, Times, serif'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <defs><clipPath id="card"><rect width="${CARD_W}" height="${CARD_H}" rx="28"/></clipPath></defs>
  <g clip-path="url(#card)">
    <rect width="${CARD_W}" height="${CARD_H}" fill="#ffffff"/>
    <!-- top-left corner -->
    <path d="M0 0 H330 C 250 40 150 120 0 230 Z" fill="${GOLD}"/>
    <path d="M0 0 H200 C 140 40 70 100 0 170 Z" fill="${BLUE}"/>
    <!-- watermark -->
    ${logoBlock(318, 36, 0.62, a.logo, 0.14)}
    <!-- text -->
    <text x="270" y="300" text-anchor="middle" font-family="${serif}" font-size="27" fill="${INK}">This is to certify that the holder</text>
    <text x="270" y="334" text-anchor="middle" font-family="${serif}" font-size="27" fill="${INK}">of this card is a staff of</text>
    ${a.logo ? `<image href="${a.logo}" x="225" y="362" width="90" height="90" preserveAspectRatio="xMidYMid meet"/>` : ''}
    <text x="270" y="494" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="40" fill="${INK}">D-GLOBAL</text>
    <text x="270" y="524" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="22" fill="${BLUE}" letter-spacing="3">GROWTHFIELD</text>
    <text x="318" y="542" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-style="italic" font-weight="700" font-size="11" fill="${INK}">...INSPIRED BY GROWTH</text>
    <text x="270" y="592" text-anchor="middle" font-family="${serif}" font-size="21" fill="${INK}">If found please return to office address or call</text>
    <text x="270" y="626" text-anchor="middle" font-family="${serif}" font-weight="700" font-size="15" fill="${INK}">${esc(ID_OFFICE_LINE_1)}</text>
    <text x="270" y="646" text-anchor="middle" font-family="${serif}" font-weight="700" font-size="15" fill="${INK}">${esc(ID_OFFICE_LINE_2)}</text>
    <text x="270" y="688" text-anchor="middle" font-family="${serif}" font-weight="700" font-size="27" fill="${INK}">${esc(ID_PHONE)}</text>
    ${a.signature ? `<image href="${a.signature}" x="170" y="700" width="200" height="66" preserveAspectRatio="xMidYMid meet"/>` : ''}
    <line x1="168" y1="770" x2="372" y2="770" stroke="${INK}" stroke-width="1.5"/>
    <text x="270" y="790" text-anchor="middle" font-family="${serif}" font-style="italic" font-weight="700" font-size="15" fill="${INK}">Authorized Signature</text>
    <!-- bottom-right corner -->
    <path d="M${CARD_W} ${CARD_H - 200} C 470 ${CARD_H - 120} 390 ${CARD_H - 50} 300 ${CARD_H} H${CARD_W} Z" fill="${GOLD}"/>
    <path d="M${CARD_W} ${CARD_H - 150} C 480 ${CARD_H - 90} 420 ${CARD_H - 40} 370 ${CARD_H} H${CARD_W} Z" fill="${BLUE}"/>
  </g>
</svg>`
}

export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

export async function toDataUrl(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src
  try {
    const res = await fetch(src)
    if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) return null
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

/** Draws an SVG onto a canvas and returns a PNG (for the PDF). */
export function svgToPng(svg: string, scale = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = CARD_W * scale
      canvas.height = CARD_H * scale
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('no canvas'))
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('svg render failed'))
    img.src = svgDataUrl(svg)
  })
}
