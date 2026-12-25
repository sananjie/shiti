import { detectLayout, layoutScan, type Layout } from './layout.ts'
import { fingerprint } from './materials.ts'
import { scan } from './parse.ts'
import { demo } from './workspace.ts'

export const examples = [
  { name: 'PDF 原卷', file: 'paper.pdf', title: '微积分与大学物理.pdf' },
  { name: '文字卷', file: 'quiz.txt', title: '微积分与大学物理.txt' },
  { name: '配套答案', file: 'key.txt', title: '微积分与大学物理-答案.txt' },
]
export function sampleUrl(file: string) {
  return new URL('./assets/demo/' + file, document.baseURI).href
}
async function asset(file: string) {
  const response = await fetch(sampleUrl(file), { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw Error('示例文件暂时不可用')
  return response.blob()
}

const subject = '拾题示例'
const title = '微积分与大学物理'

async function pdfPaper() {
  const file = new File([await asset('paper.pdf')], examples[0].title, { type: 'application/pdf' })
  return layoutScan(file, await detectLayout(file), title, subject)
}

async function imagePaper() {
  const layout: Layout = JSON.parse(await (await asset('layout.json')).text())
  const numbers = new Set(layout.cuts.map((cut) => cut.regions[0].page))
  const pages = await Promise.all(
    [...numbers].map(async (n) => {
      const blob = await asset('page-' + n + '.png')
      if ((await blob.slice(1, 4).text()) !== 'PNG') throw Error('示例题图加载失败')
      const file = new File([blob], title + ' · 第 ' + n + ' 页.png', { type: 'image/png' })
      return { n, file, id: await fingerprint(await file.arrayBuffer()) }
    }),
  )
  // Keep the PDF's paper/question IDs for deduplication, but link each cut
  // to actual image bytes so annotations and backups work without a PDF reader.
  const result = layoutScan(pages[0].file, layout, title, subject)
  result.paper.file = title + '（原卷图片）'
  result.files = pages.map((p) => p.file)
  const ids = new Map(pages.map((p) => [p.n, p.id]))
  for (const q of result.questions) {
    q.originalId = ids.get(q.regions![0].page)
  }
  return result
}

export async function samplePaper() {
  const quiz = await scan({
    path: examples[1].title,
    subject,
    title,
    text: await (await asset('quiz.txt')).text(),
  })
  if (quiz.questions.length !== 12 || quiz.questions.some((q) => !q.answer || !q.explanation))
    throw Error('示例题目不完整')
  // In the personal library prefer keeping the original PDF when it works.
  for (const load of demo ? [imagePaper, pdfPaper] : [pdfPaper, imagePaper]) {
    const result = await load().catch(() => undefined)
    if (!result || result.risk?.length || result.questions.length !== quiz.questions.length) continue
    if (
      !result.questions.every((q, i) => {
        const key = quiz.questions[i]
        return q.sourceNo === key.no && q.kind === key.kind && q.options.length === key.options.length
      })
    )
      continue
    for (const [i, q] of result.questions.entries()) {
      const key = quiz.questions[i]
      // Keep the illustration, but let narrow screens show readable answer buttons.
      q.options = key.options
      q.answer = key.answer
      q.explanation = key.explanation
      q.source = q.explanationSource = '原卷'
    }
    return result
  }
  return quiz
}
