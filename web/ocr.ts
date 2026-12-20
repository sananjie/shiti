import { createWorker, OEM, type Worker } from 'tesseract.js'
import { prepareRecognition, type PageText } from './recognition.ts'
import { screenFrame, bodyImage, cardText } from './screenLayout.ts'
import { extension, maxFileSize } from './formats.ts'

export function checkPictures(files: File[]) {
  if (!files.length) throw Error('请选择图片或扫描版 PDF。')
  if (files.some((f) => f.size > maxFileSize)) throw Error('单个文件不能超过 40 MB。')
  if (files.some((f) => !['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(extension(f.name))))
    throw Error('请使用 JPG、PNG、WebP 或 PDF。')
  if (files.length > 1 && files.some((f) => extension(f.name) === 'pdf'))
    throw Error('每次可选多张图片或一份扫描版 PDF。')
}

export function toImage(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('扫描页面渲染失败')))),
  )
}
async function prepareImage(canvas: HTMLCanvasElement, frame: ReturnType<typeof screenFrame>) {
  const cropped = frame ? bodyImage(canvas, frame) : canvas
  try {
    return { frame, image: await toImage(cropped) }
  } finally {
    if (frame) cropped.width = cropped.height = 0
  }
}

async function* images(files: File[], signal: AbortSignal, headers: boolean) {
  if (extension(files[0].name) === 'pdf') {
    const { pageImages } = await import('./pdf.ts')
    let page = 0
    for await (const item of pageImages(new Uint8Array(await files[0].arrayBuffer()), signal)) {
      // Finish the copy before the PDF renderer releases its canvas for the next page.
      yield { ...item, ...(await prepareImage(item.image, screenFrame(item.image, ++page))) }
    }
    return
  }
  for (const [i, image] of files.entries()) {
    signal.throwIfAborted()
    let source: { image: Blob; frame?: ReturnType<typeof screenFrame> } = { image }
    if (!headers && typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(image)
      try {
        if (bitmap.width * bitmap.height <= 10_000_000 && bitmap.width < bitmap.height) {
          const canvas = document.createElement('canvas')
          canvas.width = bitmap.width
          canvas.height = bitmap.height
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
          const frame = screenFrame(canvas, i + 1)
          if (frame) source = await prepareImage(canvas, frame)
          canvas.width = canvas.height = 0
        }
      } finally {
        bitmap.close()
      }
    }
    yield {
      ...source,
      total: files.length,
      label: '第 ' + (i + 1) + ' / ' + files.length + ' 张 · ' + image.name,
    }
  }
}

// Keep Latin words and code intact. OCR often separates every Chinese glyph with a space.
export function cleanOcr(text: string) {
  return text
    .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1')
    .replace(/^(\s*\d{1,5})\s*[。．](?=\s|\p{Script=Han})/gmu, '$1.')
    .replace(/^([A-H])\s*[。．、]/gm, '$1.')
    .replace(/^(正确答案|答案|参考答案|解析)[ \t]*[：:]/gm, '$1：')
    .replace(/^(正确答案|答案|参考答案)[ \t]+(?=[A-Ha-h,，、 \t]+$|正确$|错误$|对$|错$)/gm, '$1：')
    .replace(/([\u3400-\u9fff])[ \t]+(?=[。！？，、])/g, '$1')
    .trim()
}

export function laneCount(total: number, cores: number, ram?: number) {
  return total >= 4 && cores >= 4 && (ram === undefined || ram >= 4) ? 2 : 1
}

export async function recognizePages(
  files: File[],
  signal: AbortSignal,
  progress: (status: string) => void,
  phone = false,
  headers = false,
) {
  checkPictures(files)
  signal.throwIfAborted()
  const base = new URL(import.meta.env.BASE_URL + 'assets/ocr/', document.baseURI).href
  const workers: Worker[] = []
  const output: PageText[] = []
  const empty: string[] = []
  const labels: string[] = []
  const fractions: number[] = []
  let total = 0,
    finished = 0,
    stopped = false
  let rejectJob!: (reason: unknown) => void
  const failure = new Promise<never>((_, reject) => {
    rejectJob = reject
  })
  // Cancellation can occur during PDF rendering, between races.
  void failure.catch(() => {})
  const cancel = () => rejectJob(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  function report() {
    if (stopped) return
    const done = finished + fractions.reduce((a, b) => a + b, 0)
    progress(
      total === 1
        ? labels[0] + ' · ' + Math.floor(done * 100) + '%'
        : '已识别 ' +
            finished +
            ' / ' +
            total +
            ' 页 · ' +
            Math.floor((done / total) * 100) +
            '%' +
            (workers.length > 1 ? ' · 双页并行' : ''),
    )
  }
  async function start(slot: number) {
    const timeout = setTimeout(() => rejectJob(Error('识别引擎加载超时，请刷新后重试。')), 60000)
    try {
      const ready = createWorker(['chi_sim', 'eng'], OEM.LSTM_ONLY, {
        workerBlobURL: false,
        workerPath: base + 'worker.js',
        corePath: base,
        langPath: base,
        cacheMethod: 'none',
        logger: (m) => {
          if (!stopped && m.status === 'recognizing text') {
            fractions[slot] = m.progress
            report()
          }
        },
        errorHandler: () => rejectJob(Error('文字识别失败，请检查文件是否清晰、完整。')),
      }).then((w) => {
        if (stopped) void w.terminate()
        else workers[slot] = w
        return w
      })
      await Promise.race([ready, failure])
    } finally {
      clearTimeout(timeout)
    }
  }
  try {
    progress('正在加载本机中英文识别引擎…')
    const batch: Promise<void>[] = []
    for await (const item of images(files, signal, headers)) {
      signal.throwIfAborted()
      if (!total) {
        total = item.total
        const count = laneCount(
          total,
          navigator.hardwareConcurrency,
          (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
        )
        await Promise.all(Array.from({ length: count }, (_, i) => start(i)))
      }
      const pos = labels.push(item.label) - 1
      const slot = batch.length
      fractions[slot] = 0
      report()
      const work = workers[slot]
        .recognize(item.image, {}, item.frame ? { blocks: true, text: true } : { text: true })
        .then(({ data }) => {
          const grouped =
            item.frame &&
            cardText(
              item.frame,
              (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)),
            )
          const text = cleanOcr(grouped || data.text)
          output[pos] = {
            text,
            confidence: data.confidence,
            framed: !!grouped,
            incomplete: !!item.frame && !grouped,
          }
          if (!text) empty.push(item.label)
          fractions[slot] = 0
          finished++
          report()
        })
        .catch((e) => {
          rejectJob(e)
          throw e
        })
      void work.catch(() => {})
      batch.push(work)
      if (batch.length === workers.length || pos + 1 === total) {
        await Promise.race([Promise.all(batch), failure])
        batch.length = 0
      }
    }
    signal.throwIfAborted()
    const result = prepareRecognition(output, phone)
    if (!result.text) throw Error('未识别到正文，请使用清晰、方向正确的图片。')
    return { ...result, empty, pages: output }
  } finally {
    stopped = true
    signal.removeEventListener('abort', cancel)
    await Promise.all(workers.map((w) => w.terminate()))
  }
}
