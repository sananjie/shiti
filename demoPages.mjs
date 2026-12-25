import { detectLayout, layoutIssues, snapRegions } from './web/layout.ts'
import { openPdf } from './web/pdf.ts'

// Only the bundled demo is known ahead of time. Render its question pages once
// so the first lesson needs neither a PDF worker nor client-side layout detection.
export async function demoPages(bytes) {
  const layout = await detectLayout(new File([bytes], 'paper.pdf'))
  if (
    layout.cuts.length !== 12 ||
    layout.cuts.some((cut) => cut.regions.length !== 1) ||
    layout.warnings.length ||
    layoutIssues(layout).length
  )
    throw Error('示例 PDF 切题异常，请核对原卷')
  const regions = layout.cuts.flatMap((cut) => cut.regions)
  const assets = new Map()
  const task = await openPdf(new Uint8Array(bytes))
  try {
    const pdf = await task.promise
    for (const n of new Set(regions.map((r) => r.page))) {
      const page = await pdf.getPage(n)
      const viewport = page.getViewport({ scale: 2.6 })
      const surface = pdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
      try {
        await page.render({ canvas: surface.canvas, viewport }).promise
        snapRegions(
          surface.canvas,
          regions.filter((r) => r.page === n),
        )
        assets.set('demo/page-' + n + '.png', surface.canvas.toBuffer('image/png'))
      } finally {
        pdf.canvasFactory.destroy(surface)
        page.cleanup()
      }
    }
  } finally {
    await task.destroy()
  }
  assets.set('demo/layout.json', JSON.stringify(layout))
  return assets
}
