import type { Figure } from './model.ts'

// Legacy MathType stores a Windows Metafile preview next to the embedded
// object. Read only its drawing records. Never open OLE objects or links.
const symbols: Record<number, string> = {
  43: '+',
  45: '−',
  60: '<',
  61: '=',
  62: '>',
  112: 'π',
  120: 'ξ',
  162: '′',
  163: '≤',
  165: '∞',
  174: '→',
  185: '≠',
  200: '∪',
  206: '∈',
  229: '∑',
  236: '⎧',
  237: '⎨',
  238: '⎩',
  239: '⎪',
  242: '∫',
}
type Font = { size: number; italic: boolean; symbol: boolean; chinese: boolean }

function mathPreview(bytes: Uint8Array): Figure | undefined {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const int = (offset: number) => data.getInt16(offset, true)
  if (data.getUint32(0, true) !== 0x9ac6cdd7 || int(6) || int(8) || int(24) !== 9) return
  const w = int(10),
    h = int(12),
    inch = int(14)
  const em = inch / 6
  if (w <= 0 || h <= 0 || em < 10 || w / em > 64 || h / em > 20 || bytes.length > 256 * 1024) return
  const canvas = document.createElement('canvas')
  const scale = 48 / em
  canvas.width = Math.ceil(w * scale) + 6
  canvas.height = Math.ceil(h * scale) + 6
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, 3, 3)
  ctx.fillStyle = 'black'
  const objects: (Font | number | null)[] = []
  let font: Font | undefined
  let x = 0,
    y = 0,
    drawn = false
  for (let p = 40; p + 6 <= bytes.length;) {
    const end = p + data.getUint32(p, true) * 2
    if (end <= p + 5 || end > bytes.length) return
    const op = int(p + 4)
    const r = p + 6
    p = end
    if (op === 0) break
    if (op === 0x2fb || op === 0x2fa || op === 0x2fc) {
      // CREATEFONTINDIRECT, CREATEPENINDIRECT and CREATEBRUSHINDIRECT
      let slot = objects.indexOf(null)
      if (slot < 0) slot = objects.length
      if (slot > 128) return
      if (op === 0x2fb) {
        const name = new TextDecoder('gbk')
          .decode(bytes.subarray(r + 18, Math.min(r + 50, end)))
          .split('\0')[0]
        const size = Math.abs(int(r))
        if (!size || size > em * 6) return
        objects[slot] = {
          size,
          italic: !!bytes[r + 10],
          symbol: name === 'Symbol',
          chinese: bytes[r + 13] === 134 || name === '宋体',
        }
      } else objects[slot] = op === 0x2fa ? Math.abs(int(r + 2)) : 0
    } else if (op === 0x1f0) {
      if (int(r) >= 0 && int(r) < objects.length) objects[int(r)] = null
    } else if (op === 0x12d) {
      const obj = objects[int(r)]
      if (typeof obj === 'number') ctx.lineWidth = obj || 1
      else if (obj) font = obj
    } else if (op === 0x214 || op === 0x213) {
      if (op === 0x213) {
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(int(r + 2), int(r))
        ctx.stroke()
      }
      x = int(r + 2)
      y = int(r)
    } else if (op === 0x324) {
      const count = int(r)
      if (count < 3 || r + 2 + count * 4 > end) return
      ctx.beginPath()
      for (let i = 0; i < count; i++) ctx.lineTo(int(r + 2 + i * 4), int(r + 4 + i * 4))
      ctx.fill()
    } else if (op === 0xa32) {
      // EXTTEXTOUT uses the current baseline and per-glyph advances.
      const count = int(r + 4)
      const dx = r + 8 + count + (count % 2)
      if (!font || count < 1 || dx + 2 * count > end || int(r + 6)) return
      ctx.font =
        (font.italic ? 'italic ' : '') + font.size + 'px "Times New Roman", "Cambria Math", serif'
      if (font.chinese)
        ctx.fillText(new TextDecoder('gbk').decode(bytes.subarray(r + 8, r + 8 + count)), x, y)
      else
        for (let i = 0; i < count; i++) {
          const code = bytes[r + 8 + i]
          const char = font.symbol ? symbols[code] : String.fromCharCode(code)
          if (!char) return
          ctx.fillText(char, x, y)
          x += int(dx + 2 * i)
        }
      drawn = true
    } else if (![0x102, 0x201, 0x12e, 0x20b, 0x20c, 0x626, 0x209].includes(op)) return
  }
  if (drawn) return { src: canvas.toDataURL('image/png'), em: canvas.width / 48 }
}

export function wordFigure(name: string, bytes: Uint8Array): Figure | undefined {
  if (/\.wmf$/i.test(name)) {
    try {
      return mathPreview(bytes)
    } catch {
      return
    }
  }
  const type = name.split('.').at(-1)?.toLowerCase().replace(/^jpg$/, 'jpeg')
  if (!type || !['png', 'jpeg', 'webp', 'gif'].includes(type)) return
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { src: 'data:image/' + type + ';base64,' + btoa(binary) }
}
