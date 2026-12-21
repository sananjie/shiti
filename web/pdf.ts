import { getDocument, GlobalWorkerOptions, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { InputText } from './model.ts'
import { readerIssue } from './readerStatus.ts'

type Fragment = { str: string; transform: number[]; height: number; width: number; hasEOL: boolean }
function lines(items: (Fragment | { type: string })[]) {
  const out: string[] = []
  let previous: Fragment | undefined
  let line = ''
  function end() {
    if (line.trim()) out.push(line.trim())
    line = ''
    previous = undefined
  }
  for (const item of items) {
    if (!('str' in item)) continue
    if (previous) {
      const gap = item.transform[4] - previous.transform[4] - previous.width
      const dy = Math.abs(item.transform[5] - previous.transform[5])
      const height = Math.max(previous.height, item.height, 1)
      if (dy > height * 0.55) end()
      else if (gap > height * 0.22 && !line.endsWith(' ')) line += ' '
    }
    line += item.str
    if (item.hasEOL) end()
    else previous = item
  }
  end()
  return out.join('\n')
}
function pages(list: number[]) {
  return list.slice(0, 12).join('、') + (list.length > 12 ? ' 等 ' + list.length + ' 页' : ' 页')
}
export async function openPdf(bytes: Uint8Array) {
  let cMapUrl: string | undefined
  let standardFontDataUrl: string | undefined
  if (import.meta.env) {
    GlobalWorkerOptions.workerSrc = (
      await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url')
    ).default
    cMapUrl = new URL(import.meta.env.BASE_URL + 'assets/cmaps/', document.baseURI).href
    standardFontDataUrl = new URL(import.meta.env.BASE_URL + 'assets/standard_fonts/', document.baseURI)
      .href
  }
  return getDocument({
    data: bytes,
    cMapUrl,
    standardFontDataUrl,
    cMapPacked: true,
    useWorkerFetch: !!cMapUrl,
    useWasm: false,
    disableFontFace: true,
    verbosity: 0,
  })
}

export async function* pageImages(bytes: Uint8Array, signal: AbortSignal) {
  const task = await openPdf(bytes)
  try {
    const doc = await task.promise
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted()
      const page = await doc.getPage(i)
      const size = page.getViewport({ scale: 1 })
      // Re-sampling the single raster of a scanned sheet can blur Chinese strokes.
      // Use its native resolution if it covers the page, with a bound on canvas memory.
      const ops = await page.getOperatorList()
      const pictures = ops.argsArray.filter((_, index) => ops.fnArray[index] === OPS.paintImageXObject)
      let target = 2300
      if (pictures.length === 1) {
        const [, width, height] = pictures[0]
        const ratio = width / height / (size.width / size.height)
        if (Math.abs(1 - ratio) < 0.04 && Math.max(width, height) >= 1000)
          target = Math.min(3000, Math.max(width, height))
      }
      const viewport = page.getViewport({
        scale: Math.min(4, target / Math.max(size.width, size.height)),
      })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      try {
        await page.render({ canvas, viewport }).promise
        yield { image: canvas, total: doc.numPages, label: '第 ' + i + ' / ' + doc.numPages + ' 页' }
      } finally {
        page.cleanup()
        canvas.width = canvas.height = 0
      }
    }
  } finally {
    await task.destroy()
  }
}
export async function pdf(
  path: string,
  bytes: Uint8Array,
  progress?: (message: string) => void,
): Promise<InputText> {
  const task = await openPdf(bytes)
  try {
    const doc = await task.promise
    const chunks: string[] = [],
      blank: number[] = [],
      failed: number[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      progress?.('PDF 第 ' + i + ' / ' + doc.numPages + ' 页')
      try {
        const page = await doc.getPage(i)
        const content = await page.getTextContent()
        const text = lines(content.items)
        page.cleanup()
        if (!text.trim()) blank.push(i)
        else chunks.push(text)
      } catch {
        failed.push(i)
      }
    }
    const text = chunks.join('\n')
    if (!text)
      return {
        path,
        text,
        ocr: failed.length ? undefined : 'needed',
        issue: failed.length
          ? 'PDF 页面读取失败，请重新导出文字版 PDF。'
          : 'PDF 没有可选文字，可能是扫描件。请点「重新选择 → 图片识题」，用 OCR 提取文字。',
      }
    const warnings = ['仅提取文字，请对照原卷核对图片、公式和分栏顺序。']
    if (blank.length) warnings.push('第 ' + pages(blank) + '未提取到文字，若为扫描件请先做 OCR。')
    if (failed.length) warnings.push('第 ' + pages(failed) + '读取失败，请核对漏题。')
    return { path, text, warnings }
  } catch (e) {
    throw Error(readerIssue(e) ?? 'PDF 读取失败，请确认文件完整，或重新另存为文字版 PDF。')
  } finally {
    await task.destroy()
  }
}
