import { detectLayout, layoutScan } from './layout.ts'
import { scan } from './parse.ts'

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

// Use the same cuts and solutions as the downloadable examples. Never transfer user attempts.
export async function samplePaper() {
  const subject = '拾题示例'
  const title = '微积分与大学物理'
  const quiz = await scan({
    path: examples[1].title,
    subject,
    title,
    text: await (await asset('quiz.txt')).text(),
  })
  if (quiz.questions.length !== 12 || quiz.questions.some((q) => !q.answer || !q.explanation))
    throw Error('示例题目不完整')
  try {
    const file = new File([await asset('paper.pdf')], examples[0].title, { type: 'application/pdf' })
    const result = layoutScan(file, await detectLayout(file), title, subject)
    if (result.risk?.length || result.questions.length !== quiz.questions.length) return quiz
    for (const [i, q] of result.questions.entries()) {
      const key = quiz.questions[i]
      if (q.sourceNo !== key.no || q.kind !== key.kind || q.options.length !== key.options.length)
        return quiz
      // Keep the illustration, but let narrow screens show readable answer buttons.
      q.options = key.options
      q.answer = key.answer
      q.explanation = key.explanation
      q.source = q.explanationSource = '原卷'
    }
    return result
  } catch {
    // A missing PDF worker should not prevent trying the text questions.
    return quiz
  }
}
