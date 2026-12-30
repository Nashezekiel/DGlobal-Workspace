// DGG staff ID card (portrait CR80, 54 × 85.6 mm), drawn as SVG so the screen
// preview and the printed PDF look exactly the same.

export const ID_OFFICE_LINE_1 = 'Office 5, Silver Cross Plaza, M.K.O Abiola way,'
export const ID_OFFICE_LINE_2 = 'Abẹ́òkúta, Nigeria 110100'
export const ID_PHONE = '+2349124923196'
/** Optional: put the authorised signature (transparent PNG) at public/id/signature.png */
export const ID_SIGNATURE_PATH = '/id/signature.png'

const BLUE = '#2f3d9e'
const GOLD = '#f2b42c'
const INK = '#1f2a6b'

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
  const nameSize = Math.min(44, Math.floor(400 / (name.length * 0.56)))
  const role = t.role
  const roleSize = Math.min(32, Math.floor(320 / (role.length * 0.52)))
  const fit = (text: string, size: number, max: number) =>
    text.length * size * 0.56 > max ? ` textLength="${max}" lengthAdjust="spacingAndGlyphs"` : ''
  const cx = 270, cy = 395, r = 118
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <defs>
    <clipPath id="photo"><circle cx="${cx}" cy="${cy}" r="${r - 22}"/></clipPath>
    <clipPath id="card"><rect width="${CARD_W}" height="${CARD_H}" rx="28"/></clipPath>
  </defs>
  <g clip-path="url(#card)">
    <rect width="${CARD_W}" height="${CARD_H}" fill="#ffffff"/>
    <!-- gold lanyard band behind the photo -->
    <rect x="232" y="0" width="76" height="${cy}" fill="${GOLD}"/>
    <!-- blue frame with the logo panel (top right) -->
    <path d="M322 0 H${CARD_W} V196 Q${CARD_W} 226 510 226 H354 Q322 226 322 194 Z" fill="${BLUE}"/>
    <rect x="336" y="18" width="190" height="192" rx="20" fill="#ffffff"/>
    <!-- top-left corner -->
    <path d="M0 0 H190 C 150 60 80 130 0 190 Z" fill="${GOLD}"/>
    <path d="M0 0 H120 C 90 45 50 90 0 130 Z" fill="${BLUE}"/>
    ${logoBlock(342, 88, 0.7, a.logo)}
    <!-- photo with blue and gold rings -->
    <circle cx="${cx}" cy="${cy}" r="${r + 6}" fill="#ffffff"/>
    <path d="M ${cx + r * Math.cos(Math.PI * 0.2)} ${cy - r * Math.sin(Math.PI * 0.2)} A ${r} ${r} 0 1 0 ${cx + r * Math.cos(Math.PI * 1.9)} ${cy - r * Math.sin(Math.PI * 1.9)}"
          fill="none" stroke="${BLUE}" stroke-width="16" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="${r - 13}" fill="none" stroke="${GOLD}" stroke-width="9"/>
    ${a.photo
      ? `<image href="${a.photo}" x="${cx - r + 22}" y="${cy - r + 22}" width="${(r - 22) * 2}" height="${(r - 22) * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#photo)"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r - 22}" fill="#e8eaf6"/><text x="${cx}" y="${cy + 24}" text-anchor="middle" font-family="Times New Roman, Times, serif" font-weight="700" font-size="72" fill="${BLUE}">${esc(initials(t.name))}</text>`}
    <!-- name and role -->
    <rect x="44" y="556" width="452" height="76" rx="10" fill="${BLUE}"/>
    <text x="270" y="${606 - (44 - nameSize) / 3}" text-anchor="middle" font-family="Times New Roman, Times, serif" font-weight="700" font-size="${nameSize}" fill="#ffffff"${fit(name, nameSize, 420)}>${esc(name)}</text>
    <rect x="92" y="644" width="356" height="56" rx="4" fill="${GOLD}"/>
    <text x="270" y="${682 - (32 - roleSize) / 3}" text-anchor="middle" font-family="Times New Roman, Times, serif" font-style="italic" font-weight="700" font-size="${roleSize}" fill="${INK}"${fit(role, roleSize, 330)}>${esc(role)}</text>
    <!-- profile code -->
    <text x="270" y="742" text-anchor="middle" font-family="Courier New, Courier, monospace" font-weight="700" font-size="26" fill="${BLUE}" letter-spacing="3">${esc(t.code)}</text>
    <!-- bottom-left corner -->
    <path d="M0 640 C 70 690 120 770 150 ${CARD_H} H0 Z" fill="${GOLD}"/>
    <path d="M0 690 C 50 730 84 800 100 ${CARD_H} H0 Z" fill="${BLUE}"/>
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
