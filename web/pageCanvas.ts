import { db } from './db.ts'
import { fileBytes } from './materials.ts'
import { extension } from './formats.ts'
import type { Region } from './model.ts'

// Share page renders between adjacent questions. Never cache whole papers as bitmaps.
const recent = new Map<string, Promise<HTMLCanvasElement>>()
let queue = Promise.resolve()
export function releasePages() {
  recent.clear()
}

// Some tablet browsers can display a PNG but lack the bitmap decoder API.
// A data URL also works under the local server's image CSP.
export async function drawPicture(file: Blob, canvas: HTMLCanvasElement, limit: number) {
  let image: ImageBitmap | HTMLImageElement
  try {
    image = await createImageBitmap(file)
  } catch {
    image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const reader = new FileReader()
      const img = new Image()
      reader.onerror = img.onerror = () => reject(Error('图片解码失败'))
      img.onload = () => resolve(img)
      reader.onload = () => {
        img.src = String(reader.result)
      }
      reader.readAsDataURL(file)
    })
  }
  try {
    const scale = Math.min(1, limit / Math.max(image.width, image.height))
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    if ('close' in image) image.close()
  }
}

export function renderPage(id: string, page: number, file?: File) {
  const key = id + ':' + page
  const old = recent.get(key)
  if (old) {
    recent.delete(key)
    recent.set(key, old)
    return old
  }
  const job = queue.then(async () => {
    const bytes = file ? await fileBytes(file) : (await db.contents.get(id))?.bytes
    const name = file?.name ?? (await db.materials.get(id))?.name
    if (!bytes || !name) throw Error('原件不可用')
    const canvas = document.createElement('canvas')
    if (extension(name) === 'pdf') {
      const { openPdf } = await import('./pdf.ts')
      const task = await openPdf(new Uint8Array(bytes))
      try {
        const doc = await task.promise
        const sheet = await doc.getPage(page)
        const size = sheet.getViewport({ scale: 1 })
        const viewport = sheet.getViewport({
          scale: Math.min(4, 2600 / Math.max(size.width, size.height)),
        })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await sheet.render({ canvas, viewport }).promise
      } finally {
        await task.destroy()
      }
    } else {
      await drawPicture(new Blob([bytes]), canvas, 3000)
    }
    return canvas
  })
  queue = job.then(
    () => {},
    () => {
      recent.delete(key)
    },
  )
  recent.set(key, job)
  if (recent.size > 4) recent.delete(recent.keys().next().value!)
  return job
}

export function cropPage(page: HTMLCanvasElement, r: Region, target: HTMLCanvasElement) {
  const x = Math.floor(r.x * page.width),
    y = Math.floor(r.y * page.height)
  const w = Math.max(1, Math.round(r.w * page.width)),
    h = Math.max(1, Math.round(r.h * page.height))
  target.width = w
  target.height = h
  target.getContext('2d')!.drawImage(page, x, y, w, h, 0, 0, w, h)
}
