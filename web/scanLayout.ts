import type { Region } from './model.ts'

type Box = { left: number; right: number; top: number; bottom: number }
type Row = Box & { label: number; rule: boolean }
export type ScanPage = {
  regions: Region[]
  marked: boolean
  ruled: boolean
  labels: ReturnType<typeof profile>[]
}

// Work in pixels throughout. A printed score box is three horizontal rules with
// matching endpoints at the left edge. Mask it for line detection only.
function scoreBoxes(ink: Uint8Array, width: number, height: number) {
  const bars: Box[] = []
  const unit = width / 1000
  for (let y = 0; y < height; y++) {
    let left = 0
    for (let x = 0; x < width * 0.33; x++) {
      if (ink[y * width + x]) continue
      if (x - left > unit * 34 && x - left < unit * 115) {
        const prev = bars.at(-1)
        if (prev && y - prev.bottom < unit * 3 && Math.abs(x - prev.right) < unit * 7) {
          prev.bottom = y
          prev.left = Math.min(prev.left, left)
          prev.right = Math.max(prev.right, x)
        } else bars.push({ left, right: x, top: y, bottom: y })
      }
      left = x + 1
    }
  }
  const boxes: Box[] = []
  for (const bar of bars) {
    if (bar.top <= (boxes.at(-1)?.bottom || 0)) continue
    const length = bar.right - bar.left
    const matches = bars.filter(
      (b) =>
        b.top > bar.bottom + length * 0.2 &&
        b.top < bar.top + length * 2.3 &&
        Math.abs(b.right - bar.right) < unit * 8 &&
        Math.abs(b.left - bar.left) < unit * 12,
    )
    if (matches.length < 2 || matches[1].top - bar.top < length) continue
    const box = {
      ...bar,
      right: Math.max(bar.right, matches[0].right, matches[1].right),
      bottom: matches[1].bottom,
    }
    boxes.push(box)
    const end = Math.min(height, box.bottom + Math.ceil(unit * 6))
    for (let y = Math.max(0, box.top - Math.ceil(unit * 6)); y < end; y++)
      ink.fill(0, y * width, y * width + box.right + Math.ceil(unit * 4))
  }
  return boxes
}

function lines(ink: Uint8Array, width: number, height: number) {
  const unit = width / 1000
  const rows: Row[] = []
  const columns = new Uint16Array(width)
  let top = -1,
    bottom = 0
  function finish() {
    if (bottom - top < 4 * unit) return
    columns.fill(0)
    let rule = false
    for (let y = top; y <= bottom; y++) {
      let run = 0
      for (let x = 0; x < width; x++) {
        if (ink[y * width + x]) {
          columns[x]++
          if (++run > unit * 60) rule = true
        } else run = 0
      }
    }
    const left = columns.findIndex((n) => n > unit)
    const right = columns.findLastIndex((n) => n > unit)
    if (left < 0 || right - left < unit * 75) return
    // An isolated, narrow prefix in the margin is a possible handwritten number.
    let label = left,
      gap = 0
    for (let x = left; x < right; x++) {
      if (columns[x] > unit) {
        label = x
        gap = 0
      } else if (++gap > unit * 8) break
    }
    rows.push({ top, bottom, left, right, label, rule })
  }
  for (let y = 0; y < height; y++) {
    let count = 0
    for (let x = 0; x < width; x++) count += ink[y * width + x]
    if (count > 1.5 * unit) {
      if (top < 0) top = y
      bottom = y
    } else if (top >= 0 && y - bottom > unit * 4) {
      finish()
      top = -1
    }
  }
  if (top >= 0) finish()
  return rows
}

export function scanPage(canvas: HTMLCanvasElement, page: number): ScanPage {
  const { width, height } = canvas
  const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const ink = new Uint8Array(width * height)
  let markedRows = 0,
    colored = 0,
    busy = 0
  for (let y = 0; y < height; y++) {
    let color = 0,
      dark = 0
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const r = data[4 * i],
        g = data[4 * i + 1],
        b = data[4 * i + 2]
      if (r + g + b < 480) {
        ink[i] = 1
        dark++
      }
      if (Math.max(r, g, b) - Math.min(r, g, b) > 50 && Math.min(r, g, b) < 190) color++
    }
    if (color > width * 0.003) markedRows++
    if (dark > width * 0.012) busy++
    colored += color
  }
  // Only flag widespread colored strokes across dense writing, not a few highlights.
  const marked = markedRows > height * 0.42 && busy > height * 0.55 && colored > width * height * 0.007
  const result: ScanPage = { regions: [], labels: [], marked, ruled: false }
  if (marked) return result
  const boxes = scoreBoxes(ink, width, height)
  const rows = lines(ink, width, height).filter(
    (r) =>
      r.top < height * 0.96 &&
      !(r.top > height * 0.8 && r.left > width * 0.38 && r.right - r.left < width * 0.21),
  )
  const starts = new Set<Row>()
  for (const box of boxes) {
    const group = rows.filter(
      (r) =>
        r.bottom >= box.top &&
        r.top <= box.bottom &&
        r.left >= box.right &&
        r.left - box.right < width * 0.065,
    )
    if (!group.length) continue
    // A section heading may occupy the first line beside the score cell.
    const header =
      group.length > 1 &&
      group[0].top < box.top &&
      group[0].bottom < box.top + (box.bottom - box.top) * 0.3
    starts.add(group[header ? 1 : 0])
  }
  // Unboxed questions need repeated aligned short prefixes. Use the median
  // margin so a wobbly handwritten digit does not split off a continuation.
  const candidates = rows.filter(
    (r) =>
      r.left < width * 0.32 &&
      r.label - r.left < width * 0.037 &&
      !boxes.some((b) => r.top < b.bottom && r.bottom > b.top),
  )
  const margin = candidates.length ? Math.min(...candidates.map((r) => r.left)) : 0
  const cluster = candidates
    .filter((r) => r.left - margin <= width * 0.02)
    .map((r) => r.left)
    .sort((a, b) => a - b)
  const aligned = candidates.filter(
    (r) => Math.abs(r.left - cluster[Math.floor(cluster.length / 2)]) <= width * 0.014,
  )
  if (aligned.length >= 3) for (const row of aligned) starts.add(row)
  const anchors = rows.filter((r) => starts.has(r))
  let ruled = 0
  for (const [i, row] of anchors.entries()) {
    const group = rows.filter((r) => r.top >= row.top && r.top < (anchors[i + 1]?.top ?? height))
    const last = group.at(-1)!
    const pad = Math.ceil(width * 0.006)
    const left = Math.max(0, Math.min(...group.map((r) => r.left)) - pad)
    const top = Math.max(0, row.top - pad)
    const right = Math.min(width, Math.max(...group.map((r) => r.right)) + pad)
    const bottom = Math.min(height, last.bottom + pad)
    result.regions.push({
      page,
      x: left / width,
      w: (right - left) / width,
      y: top / height,
      h: (bottom - top) / height,
    })
    result.labels.push(profile(ink, width, { ...row, right: row.label }))
    if (group.some((r) => r.rule)) ruled++
  }
  result.ruled = ruled >= 3 && ruled >= anchors.length * 0.6
  return result
}

// Use small binary profiles of the printed prefixes, never OCR the formula itself.
function profile(ink: Uint8Array, width: number, box: Box) {
  let top = box.bottom,
    bottom = box.top,
    left = box.right,
    right = box.left
  for (let y = box.top; y <= box.bottom; y++)
    for (let x = box.left; x <= box.right; x++)
      if (ink[y * width + x]) {
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
  const pixels = new Uint8Array(32 * 22)
  const w = right - left + 1,
    h = bottom - top + 1
  for (let y = 0; y < 22; y++)
    for (let x = 0; x < 32; x++)
      pixels[y * 32 + x] =
        ink[(top + Math.floor(((y + 0.5) * h) / 22)) * width + left + Math.floor(((x + 0.5) * w) / 32)]
  return { pixels, ratio: w / h }
}
export function printedOrder(pages: ScanPage[]) {
  const labels = pages.flatMap((p) => p.labels)
  if (!labels.length || labels.length > 100 || typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = 120
  canvas.height = 60
  const ctx = canvas.getContext('2d')!
  ctx.font = '52px "Times New Roman", serif'
  const samples = labels.map((_, i) => {
    ctx.clearRect(0, 0, 120, 60)
    ctx.fillText(i + 1 + '.', 2, 48)
    const data = ctx.getImageData(0, 0, 120, 60).data
    const ink = Uint8Array.from({ length: 120 * 60 }, (_, j) => (data[j * 4 + 3] > 100 ? 1 : 0))
    return profile(ink, 120, { left: 0, top: 0, right: 119, bottom: 59 })
  })
  const order = labels.map(({ pixels, ratio }) => {
    let best = 0,
      distance = 0.28
    for (const [i, s] of samples.entries()) {
      let delta = 0
      for (let j = 0; j < pixels.length; j++) delta += pixels[j] ^ s.pixels[j]
      const d = delta / pixels.length + Math.abs(s.ratio - ratio) * 0.2
      if (d < distance) {
        best = i + 1
        distance = d
      }
    }
    return best
  })
  // Reject partial guesses. Only a complete permutation can reorder original pages.
  if (!order.includes(0) && new Set(order).size === order.length) return order
}
