import type { Kind, Region, Scan, Question } from './model.ts'
import { fileBytes, fingerprint } from './materials.ts'
import { screenFrame, headerImage } from './screenLayout.ts'
import { printedOrder, scanPage, type ScanPage } from './scanLayout.ts'
import { extension } from './formats.ts'

export interface Cut {
  regions: Region[]
  section: string
  number: number
  kind: Kind
  count: number
  points: number
  text: string
}
export interface Layout {
  id: string
  pages: number
  cuts: Cut[]
  expected: number
  warnings: string[]
  sections?: { title: string; page: number; expected?: number }[]
  inlineAnswers?: boolean
  skipReason?: string
}
type Line = { x: number; y: number; h: number; text: string }
type Item = { str: string; transform: number[]; height: number; width: number }
type View = { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] }
export function pageLines(items: (Item | { type: string })[], view: View) {
  const groups: ItemGroup[] = []
  type ItemGroup = Line & { parts: Line[] }
  const words = items
    .flatMap((t) => {
      if (!('str' in t) || !t.str.trim() || Math.abs(t.transform[1]) > Math.abs(t.transform[0]))
        return []
      const [x, y] = view.convertToViewportPoint(t.transform[4], t.transform[5])
      return [
        {
          x: x / view.width,
          y: y / view.height,
          h: t.height / view.height,
          text: t.str.trim(),
          w: t.width / view.width,
        },
      ]
    })
    .sort((a, b) => a.y - b.y)
  for (const w of words) {
    const row = groups.at(-1)
    if (row && Math.abs(w.y - row.y) <= Math.min(w.h, row.h) * 0.38) {
      row.parts.push(w)
      if (w.x < row.x) {
        row.x = w.x
        row.h = w.h
        row.y = w.y
      }
    } else groups.push({ ...w, parts: [w] })
  }
  const lines = groups.map(({ parts, ...line }) => ({
    ...line,
    text: parts
      .sort((a, b) => a.x - b.x)
      .map((w) => w.text)
      .join(''),
  }))
  return lines.filter((l) => l.text)
}
const part =
  /^(?:第[一二三四五六七八九十\d]+部分|[一二三四五六七八九十]+[、.．。:：])?(单项选择|多项选择|单选|多选|选择|不定项选择|判断|填空|简答|计算|解答|证明|论述|编程|材料分析)题/
const question = /^(?:第(\d{1,3})题|(\d{1,3})[、．.。])/
function asKind(type: string): Kind {
  if (/多|不定/.test(type)) return '多选题'
  if (/选/.test(type)) return '单选题'
  return (type + '题') as Kind
}
export function splitLayout(id: string, pages: Line[][]): Layout {
  const layout: Layout = { id, pages: pages.length, cuts: [], expected: 0, warnings: [] }
  const sections: NonNullable<Layout['sections']> = []
  let current: Cut | undefined
  let section = '',
    kind: Kind = '解答题',
    points = 0
  layout.inlineAnswers = pages.some((lines) =>
    lines.some((l) => /^(?:正确答案|参考答案|答案|解析)[:：]/.test(l.text.trim())),
  )
  const bodyStart = pages.findIndex((lines) => lines.some((r) => /以下为试[题卷]|试题部分/.test(r.text)))
  const text = (l: Line) => l.text.replace(/\s/g, '')
  const footer = (l: Line) => l.y > 0.7 && /^(?:第)?\d+页(?:共\d+页)?$/.test(text(l))
  const starts = (l: Line) => l.x < 0.42 && l.h > 0.005 && l.h < 0.05 && l.text.trim().match(question)
  for (const [i, lines] of pages.entries()) {
    if (i < bodyStart) continue
    if (
      lines.some((l) => /以下为答题[卷卡]|^答题卡$/.test(text(l))) &&
      !lines.some((l) => /以下为试题/.test(text(l)))
    )
      continue
    if (lines.slice(0, 4).some((l) => /^(?:参考答案|答案与解析)$/.test(text(l)))) break
    if (!lines.length) {
      layout.warnings.push('第 ' + (i + 1) + ' 页无文字定位，请对照原件框选')
      continue
    }
    const startLines = lines.filter((l) => starts(l) && !/^\d+[、.．]解[:：]/.test(text(l)))
    const left = startLines.length ? Math.min(...startLines.map((l) => l.x)) : 0.18
    const events = lines.filter((l) => {
      if (part.test(text(l)) && l.x < 0.45) return true
      return startLines.includes(l) && l.x <= left + 0.052 && !/^\d+[.．]\d/.test(l.text.trim())
    })
    let top = Math.max(0, (lines.find((l) => l.x >= left - 0.045 && l.y > 0.025)?.y ?? 0.04) - 0.028)
    let x = Math.max(0, left - 0.035)
    function finish(bottom: number) {
      if (!current || bottom - top < 0.006) return
      const foot = lines.find((l) => footer(l) && l.y > top && l.y < bottom)
      if ((foot && bottom - foot.y < 0.022) || (foot && bottom === 0.975))
        bottom = foot.y - foot.h * 1.35
      if (bottom - top < 0.006) return
      const rows = lines.filter(
        (l) =>
          !footer(l) &&
          l.y > top &&
          l.y <= bottom + 0.001 &&
          l.x >= x - 0.008 &&
          l.y < 0.976 &&
          !/^(?:诚信应考|密封线|以下为|第\d+页)/.test(text(l)),
      )
      if (!rows.length && bottom - top < 0.13) return
      const words = rows
        .map((l) => l.text)
        .join('')
        .replace(/[\uE000-\uF8FF]/g, '')
      const marks = [...words.matchAll(/(?:[（(【\[]([A-H])[）)】\]]|([A-H])[、.．])/g)].map(
        (m) => m[1] || m[2],
      )
      if (marks.includes('A') && marks.includes('B')) {
        current.count = Math.min(8, Math.max(current.count, ...marks.map((c) => c.charCodeAt(0) - 64)))
        if (!current.section && current.kind === '解答题') current.kind = '单选题'
      }
      if (!current.text)
        current.text =
          rows
            .find((l) => starts(l))
            ?.text.replace(question, '')
            .replace(/[\uE000-\uF8FF]/g, '')
            .trim()
            .slice(0, 80) || ''
      current.regions.push({
        page: i + 1,
        x,
        y: top,
        w: Math.min(1 - x, 1 - 2 * x + 0.038),
        h: bottom - top,
      })
    }
    for (const l of events) {
      const line = text(l)
      const header = line.match(part)
      const m = line.match(question)
      const n = Number(m?.[1] || m?.[2])
      if (!header && (!n || /^\d+[、.．]解[:：]/.test(line))) continue
      const boundary = Math.max(0, l.y - l.h * 1.27)
      finish(boundary)
      if (header) {
        current = undefined
        section = header[0]
        kind = asKind(header[1])
        const expected = Number(line.slice(header[0].length).match(/共(\d+)(?:小)?题/)?.[1]) || undefined
        sections.push({ title: section, page: i + 1, expected })
        points = Number(line.match(/每(?:小)?题([\d.]+)分/)?.[1] || 0)
        continue
      }
      const explicit = line.replace(question, '').match(part)
      current = {
        section,
        number: n,
        kind: explicit ? asKind(explicit[1]) : kind,
        count: 0,
        points,
        regions: [],
        text: '',
      }
      layout.cuts.push(current)
      top = boundary
      x = Math.max(0, l.x - 0.035)
    }
    finish(0.975)
  }
  layout.cuts = layout.cuts.filter((c) => c.regions.length)
  for (const cut of layout.cuts) {
    cut.count = cut.count || 4
    if (cut.count < 3) cut.count = 4
  }
  // '12 空' counts blanks, '18 分' counts marks. A subtotal is never a paper total.
  layout.sections = sections
  if (
    sections.length &&
    sections.every((s) => s.expected) &&
    new Set(sections.map((s) => s.title)).size === sections.length &&
    layout.cuts.every((c) => c.section)
  ) {
    layout.expected = sections.reduce((sum, s) => sum + (s.expected || 0), 0)
  }
  return layout
}

// Recalculate after edits. Keep derived warnings out of the original scan metadata.
export function layoutIssues(layout: Layout) {
  const messages: string[] = []
  const grouped = new Map<string, Cut[]>()
  for (const cut of layout.cuts) {
    const group = grouped.get(cut.section) || []
    if (!Number.isInteger(cut.number) || cut.number < 1) messages.push('题号应为正整数')
    else if (group.some((c) => c.number === cut.number))
      messages.push(
        '第 ' +
          cut.regions[0].page +
          ' 页 · ' +
          (cut.section || cut.kind) +
          ' 第 ' +
          cut.number +
          ' 题在同一分区重复',
      )
    group.push(cut)
    grouped.set(cut.section, group)
  }
  const sections = layout.sections || []
  for (const s of sections) {
    if (sections.filter((other) => other.title === s.title).length !== 1) continue
    const cuts = grouped.get(s.title) || []
    if (s.expected && s.expected !== cuts.length)
      messages.push(
        '第 ' +
          s.page +
          ' 页 · ' +
          s.title +
          ' 标注 ' +
          s.expected +
          ' 题，当前切出 ' +
          cuts.length +
          ' 题',
      )
    for (let i = 1; i < cuts.length; i++) {
      const previous = cuts[i - 1],
        next = cuts[i]
      if (next.number > previous.number + 1 && !cuts.some((c) => c.number === previous.number + 1))
        messages.push(
          '第 ' +
            next.regions[0].page +
            ' 页 · ' +
            s.title +
            ' 从第 ' +
            previous.number +
            ' 题跳到第 ' +
            next.number +
            ' 题，请核对分割线',
        )
    }
  }
  return messages
}
// Move a boundary only as far as a nearby blank scanline. This keeps superscripts
// and fractions that extend outside the text layer's baseline box.
export function snapRegions(canvas: HTMLCanvasElement, regions: Region[]) {
  const { width, height } = canvas
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const rows = new Uint16Array(height)
  for (let y = 0; y < height; y++) {
    for (let x = Math.floor(width * 0.115); x < width * 0.91; x++) {
      const k = 4 * (y * width + x)
      if (pixels[k] + pixels[k + 1] + pixels[k + 2] < 660) rows[y]++
    }
  }
  function gap(at: number) {
    const pos = Math.round(at * height)
    for (let i = 0; i < height * 0.008; i++) {
      for (const j of [pos + i, pos - i])
        if (j > 0 && j < height && rows[j] === 0 && rows[j - 1] === 0) return j
    }
    return pos
  }
  for (const region of regions) {
    let top = gap(region.y),
      bottom = gap(region.y + region.h)
    // Reduce excess whitespace on continuation pages without cropping drawings.
    while (bottom > top + 5 && !rows[bottom - 1]) bottom--
    while (top < bottom - 5 && !rows[top]) top++
    if (bottom - top < height * 0.007) continue
    region.y = Math.max(0, top - 2) / height
    region.h = Math.min(1, (bottom + 2) / height) - region.y
  }
}
export function screenCut(region: Region, count: number, header: string): Cut {
  const s = header.replace(/\s+/g, '').replace(/^[Il|/](?=[.、,，。]?[单多判])/, '1')
  const type = s.match(/多选|单选|判断/)?.[0]
  const score = s.match(/[（(]([\dIl|.]+)分/)
  const kind = type ? asKind(type) : '解答题'
  return {
    regions: [region],
    section: '',
    number: Number(s.match(/^\d{1,4}/)?.[0]) || region.page,
    kind,
    count,
    points: score ? Number(score[1].replace(/[Il|]/g, '1')) || 0 : 0,
    text: '',
  }
}

export async function detectLayout(
  file: File,
  progress: (s: string) => void = () => {},
  signal = new AbortController().signal,
) {
  const bytes = await fileBytes(file)
  const id = await fingerprint(bytes)
  if (extension(file.name) !== 'pdf') return { id, pages: 1, cuts: [], warnings: [], expected: 0 }
  const { openPdf } = await import('./pdf.ts')
  const task = await openPdf(new Uint8Array(bytes))
  try {
    const pdf = await task.promise
    const pages: Line[][] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      progress('定位题目 · ' + n + ' / ' + pdf.numPages + ' 页')
      const page = await pdf.getPage(n)
      try {
        pages.push(pageLines((await page.getTextContent()).items, page.getViewport({ scale: 1 })))
      } finally {
        page.cleanup()
      }
    }
    const layout = splitLayout(id, pages)
    if (typeof document !== 'undefined' && pdf.numPages <= 80) {
      const regions = layout.cuts.flatMap((c) => c.regions)
      // A scanner may have added only a watermark/page number in the text layer.
      const scanned =
        !regions.length &&
        pages.every((p) => p.filter((l) => l.y < 0.93).reduce((n, l) => n + l.text.length, 0) < 16)
      const scans: ScanPage[] = []
      const screens: { area: Region; count: number; file: File }[] = []
      const indices = scanned ? pages.map((_, i) => i + 1) : new Set(regions.map((r) => r.page))
      for (const n of indices) {
        signal.throwIfAborted()
        progress((scanned ? '按图像定位题目' : '对齐分割线') + ' · ' + n + ' / ' + pdf.numPages + ' 页')
        const sheet = await pdf.getPage(n)
        const canvas = document.createElement('canvas')
        try {
          const base = sheet.getViewport({ scale: 1 })
          const viewport = sheet.getViewport({
            scale: (scanned ? 2300 : 1250) / Math.max(base.width, base.height),
          })
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          await sheet.render({ canvas, viewport }).promise
          if (scanned) {
            const f = screenFrame(canvas, n)
            if (f) {
              const { toImage } = await import('./ocr.ts')
              const thumb = headerImage(canvas, f)
              const file = new File([await toImage(thumb)], n + '.png', { type: 'image/png' })
              thumb.width = thumb.height = 0
              screens.push({ area: f.area, count: f.cards.length, file })
            } else scans.push(scanPage(canvas, n))
            continue
          }
          snapRegions(
            canvas,
            regions.filter((r) => r.page === n),
          )
        } catch {
          layout.warnings.push('第 ' + n + ' 页请核对切边')
        } finally {
          canvas.width = canvas.height = 0
          sheet.cleanup()
        }
      }
      if (scans.length && !screens.length) applyScans(layout, scans)
      if (screens.length) {
        // Only the short header needs OCR. Keep stems, options and figures as original pixels.
        const { recognizePages } = await import('./ocr.ts')
        const labels = await recognizePages(
          screens.map((s) => s.file),
          signal,
          progress,
          false,
          true,
        )
          .then((result) => result.pages)
          .catch(() => [])
        signal.throwIfAborted()
        layout.cuts = screens.map((s, i) => screenCut(s.area, s.count, labels[i]?.text || ''))
        const used = new Set<number>()
        let group = 1
        for (const cut of layout.cuts) {
          if (used.has(cut.number)) {
            group++
            used.clear()
          }
          used.add(cut.number)
          cut.section = '第 ' + group + ' 组'
        }
        layout.expected = pdf.numPages
        const covered = new Set(screens.map((s) => s.area.page))
        layout.warnings = pages.flatMap((_, i) =>
          covered.has(i + 1) ? [] : ['第 ' + (i + 1) + ' 页请对照原件框选'],
        )
        for (const c of layout.cuts)
          if (c.kind === '解答题' || (c.kind === '判断题' && c.count !== 2))
            layout.warnings.push('第 ' + c.regions[0].page + ' 页请核对题型')
      }
    }
    return layout
  } finally {
    await task.destroy()
  }
}
export function applyScans(layout: Layout, scans: ScanPage[]) {
  const marked = scans.filter((s) => s.marked).length
  if (marked && ((marked >= 2 && marked >= scans.length / 3) || !scans.some((s) => s.regions.length))) {
    layout.skipReason =
      '温馨提示：检测到大面积彩色笔迹或批改痕迹，暂不支持可靠自动切题。建议换用干净原卷，也可手动框选。'
    return
  }
  const regions = scans.flatMap((s) => s.regions)
  if (!regions.length) return
  const order = printedOrder(scans)
  const covered = new Set(regions.map((r) => r.page))
  layout.warnings = [
    order
      ? '按扫描图像切题，请核对题型和切边。'
      : '按图像位置切题，题号暂按页面顺序排列，请对照原卷核对题号、题型和切边。',
  ]
  for (let i = 1; i <= layout.pages; i++)
    if (!covered.has(i)) layout.warnings.push('第 ' + i + ' 页未自动定位，请对照原件框选')
  let i = 0
  for (const scan of scans) {
    for (const region of scan.regions) {
      layout.cuts.push({
        regions: [region],
        number: order?.[i] ?? i + 1,
        section: '',
        kind: scan.ruled && scan.regions.length >= 3 ? '填空题' : '解答题',
        count: 4,
        points: 0,
        text: '',
      })
      i++
    }
  }
  if (order?.some((n, i) => n !== i + 1)) {
    layout.cuts.sort((a, b) => a.number - b.number)
    layout.warnings.push('原卷页序与题号顺序不同，已按识别到的题号排列，请核对。')
  }
}
export function layoutScan(file: File, layout: Layout, title: string, subject: string): Scan {
  const id = 'page-' + layout.id.slice(0, 24)
  const questions = layout.cuts.map((cut, i): Question => ({
    id: id + '-' + (i + 1),
    paperId: id,
    no: i + 1,
    section: cut.section,
    sourceNo: cut.number,
    kind: cut.kind,
    points: cut.points,
    originalId: layout.id,
    regions: cut.regions.map((r) => ({ ...r })),
    stem: cut.text || '请阅读原题',
    options: ['单选题', '多选题'].includes(cut.kind)
      ? Array.from({ length: cut.count }, (_, j) => '原卷选项 ' + String.fromCharCode(65 + j))
      : [],
    answer: '',
    history: '未知',
    source: '待补充',
    note: '',
    explanation: '',
    favorite: false,
    unsure: false,
  }))
  return {
    paper: {
      id,
      file: file.name,
      title,
      subject,
      added: Date.now(),
      expected: layout.expected || undefined,
      expectedSource: !layout.expected
        ? undefined
        : layout.sections?.length
          ? '各大题标注合计'
          : '按一页一题预计',
    },
    files: [file],
    questions,
    notices: [],
    failed: 0,
    skipped: questions.length ? '' : layout.skipReason || '请先框选题目',
    risk: [...layout.warnings, ...layoutIssues(layout)],
  }
}
