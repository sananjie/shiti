import type { Region } from './model.ts'

type Band = { top: number; bottom: number }
export interface ScreenFrame {
  area: Region
  left: number
  width: number
  top: number
  cards: Band[]
}

// A phone quiz usually shows full-width white answer cards on a tinted background.
// Require repeated gutters on both sides so plain white exam sheets are left alone.
export function screenFrame(canvas: HTMLCanvasElement, page: number): ScreenFrame | undefined {
  const { width: w, height: h } = canvas
  if (h < w || w < 200) return
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, w, h).data
  const step = Math.max(1, Math.floor(w / 320))
  let left = 0,
    width = 0,
    top = 0
  for (let y = Math.floor(h * 0.07); y < h * 0.34; y += step) {
    let first = w,
      last = 0,
      n = 0
    for (let x = 0; x < w; x += step) {
      const k = (w * y + x) * 4
      if (
        pixels[k] >= 228 &&
        pixels[k] < 251 &&
        pixels[k + 2] - pixels[k] >= 1 &&
        pixels[k + 2] - pixels[k] < 12
      ) {
        first = Math.min(x, first)
        last = x
        n++
      }
    }
    if (n * step > w * 0.34 && n * step > (last - first) * 0.89) {
      left = first
      width = last - first + 1
      top = y
      break
    }
  }
  if (!width || width / h < 0.33 || width / h > 0.75) return
  const cards: Band[] = []
  let start = 0,
    last = 0,
    solid = 0
  function finish() {
    if (start && last - start > width * 0.085 && solid > width * 0.04)
      cards.push({ top: start, bottom: last })
    start = 0
    solid = 0
  }
  for (let y = top; y < h; y++) {
    let count = 0
    for (let i = 0; i < 60; i++) {
      const k = (w * y + left + Math.round(width * (0.07 + (i * 0.86) / 59))) * 4
      if (pixels[k] > 251 && pixels[k + 1] > 251 && pixels[k + 2] > 251) count++
    }
    if (count >= 25) {
      if (count > 48) solid++
      if (!start) start = y
      last = y
    } else if (start && y - last > width * 0.021) finish()
  }
  finish()
  if (cards.length < 2 || cards.length > 8 || cards[0].top - top < width * 0.12) return
  for (let i = 1; i < cards.length; i++) {
    const gap = cards[i].top - cards[i - 1].bottom
    if (gap < width * 0.008 || gap > width * 0.064) return
  }
  const bottom = cards.at(-1)!.bottom + width * 0.015
  if (bottom > h) return
  return {
    top,
    left,
    width,
    cards,
    area: {
      page,
      x: (left + width * 0.02) / w,
      y: (top + width * 0.01) / h,
      w: (width * 0.96) / w,
      h: (bottom - top - width * 0.01) / h,
    },
  }
}

export function headerImage(source: HTMLCanvasElement, frame: ScreenFrame) {
  const { left, width, top } = frame
  const thumb = document.createElement('canvas')
  thumb.width = 440
  thumb.height = 94
  thumb
    .getContext('2d')!
    .drawImage(
      source,
      left + width * 0.02,
      top + width * 0.021,
      width * 0.42,
      width * 0.09,
      0,
      0,
      440,
      94,
    )
  return thumb
}

// Exclude the original letter column, then reattach labels by word positions.
export function bodyImage(source: HTMLCanvasElement, frame: ScreenFrame) {
  const { left, width, top, cards } = frame
  const body = document.createElement('canvas')
  body.width = width
  body.height = Math.ceil(cards.at(-1)!.bottom - top)
  const ctx = body.getContext('2d')!
  ctx.drawImage(source, -left, -top)
  ctx.fillStyle = 'white'
  for (const c of cards) ctx.fillRect(0, c.top - top, Math.floor(width * 0.148), c.bottom - c.top)
  const img = ctx.getImageData(0, 0, body.width, body.height)
  for (let k = 0; k < img.data.length; k += 4) {
    if (img.data[k] > 210) img.data[k] = img.data[k + 1] = img.data[k + 2] = 255
  }
  ctx.putImageData(img, 0, 0)
  return body
}

type OcrLine = { text: string; bbox: { y0: number; y1: number } }
export function cardText(frame: ScreenFrame, lines: OcrLine[]) {
  const parts = Array.from({ length: frame.cards.length + 1 }, () => [] as string[])
  for (const line of lines) {
    const y = frame.top + (line.bbox.y0 + line.bbox.y1) / 2
    const card = frame.cards.findIndex((c) => y >= c.top && y <= c.bottom)
    if (card < 0 && y >= frame.cards[0].top) continue
    parts[card + 1].push(line.text.trim())
  }
  const [stem, ...options] = parts.map((p) => p.join('\n').trim())
  if (!stem || options.some((o) => !o)) return
  return [stem, ...options.map((o, i) => String.fromCharCode(65 + i) + '. ' + o)].join('\n')
}
