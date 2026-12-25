import { inferKind, textBlocks } from './questionText.ts'
import { normalize, types, type Paper, type Question, type UnreadBlock, type Kind } from './model.ts'

export const letterWarning = '原题括号内含字母，请核对题干'
export const hasLetter = (stem: string) => /[（(]\s*[A-H]\s*[)）]/.test(stem)
// Older scans stored several warnings as a single string. One warning itself contains a comma.
export function currentNote(q: Pick<Question, 'note' | 'stem'>) {
  if (!q.note.includes(letterWarning) || hasLetter(q.stem)) return q.note
  return q.note
    .replace(letterWarning, '')
    .replace(/，{2,}/g, '，')
    .replace(/^，|，$/g, '')
}

export interface Correction {
  original?: Question
  block?: UnreadBlock
  question: Question
}
export const attention = (p: Paper, qs: Question[]) =>
  (p.pending?.length || 0) + qs.filter((q) => q.note).length
export const mismatch = (p: Paper, qs: Question[]) =>
  p.expected !== undefined && p.expected !== qs.length + (p.pending?.length || 0)

export function countWarning(p: Paper, qs: Question[]) {
  if (!mismatch(p, qs)) return ''
  const total = qs.length + (p.pending?.length || 0)
  return (
    (p.expectedSource || '导入时预计') +
    ' ' +
    p.expected +
    ' 题，定位到 ' +
    total +
    ' 个题号，与预期不符。仅凭数量无法确定哪题多切或漏切。'
  )
}

export function newDraft(p: Paper, qs: Question[], block?: UnreadBlock): Question {
  let no = 1
  const used = new Set(qs.map((q) => q.no))
  while (used.has(no)) no++
  if (block && !used.has(block.no)) no = block.no
  const raw = block?.raw || ''
  // Keep the failed block next to the editor even if we cannot reconstruct all its fields.
  const detail = textBlocks(raw).blocks[0]?.body ?? raw
  const body = detail.split(/^(?:本题得分|正确答案|参考答案|答案|解析)\s*[:：]/m)[0]
  const kind = types.includes(block?.kind as Kind)
    ? (block!.kind as Kind)
    : inferKind(body, '', false) || '解答题'
  const choice = kind === '单选题' || kind === '多选题'
  const parts = choice
    ? body.split(/^[ \t]*[A-H](?:[.、．:：)）][ \t]*|[ \t]+(?=\S)|[ \t]*$)/gm)
    : [body]
  return {
    figures: block?.figures,
    paperId: p.id,
    id: '',
    no,
    kind,
    stem: parts[0].trim(),
    options: !choice ? [] : parts.length > 1 ? parts.slice(1, 9).map((x) => x.trim()) : ['', ''],
    points: Number(raw.match(/[（(]([\d.]+)分/)?.[1]) || 0,
    history: '未知',
    answer: '',
    source: '待补充',
    explanation: '',
    note: '',
    favorite: false,
    unsure: false,
    raw,
  }
}

// Import drafts and stored questions must obey the same constraints.
export function correct(paper: Paper, qs: Question[], edit: Correction) {
  const { question: d, original, block } = edit
  if (original && !qs.some((q) => q.id === original.id)) throw Error('题目已移除，请重新打开详情')
  if (block && !paper.pending?.some((b) => b.key === block.key)) throw Error('此题已补录，请刷新')
  const no = original?.no ?? d.no
  if (!Number.isSafeInteger(no) || no < 1) throw Error('请填写正整数题号')
  if (qs.some((q) => q.no === no && q.id !== original?.id)) throw Error('该题号已存在，请换一个题号')
  if (!types.includes(d.kind) || !d.stem.trim()) throw Error('请选择题型并填写题干')
  const choice = d.kind === '单选题' || d.kind === '多选题'
  const options = choice ? d.options.map((o) => o.trim()) : []
  if (choice && (options.length < 2 || options.length > 8 || options.some((o) => !o)))
    throw Error('选择题需有 2 至 8 个完整选项，请补全或移除空行')
  const q: Question = {
    ...d,
    id: original?.id ?? paper.id + '-' + no,
    paperId: paper.id,
    no,
    stem: d.stem.trim(),
    options,
    explanation: d.explanation.trim(),
  }
  q.note = currentNote(q)
  // Clear only flags for the fields that changed. Explicit review can still clear all flags.
  if (original?.note && q.note) {
    if (q.stem !== original.stem) q.note = q.note.replace(/题干疑似乱码/g, '')
    if (JSON.stringify(q.options) !== JSON.stringify(original.options))
      q.note = q.note.replace(/可能有合并选项|选项疑似乱码/g, '')
    if (q.kind !== original.kind) q.note = q.note.replace(/未标明题型，已推断为[^，]+，请核对/g, '')
    q.note = q.note.replace(/，{2,}/g, '，').replace(/^，|，$/g, '')
  }
  if (!q.note && (original?.note || block)) q.reviewed = true
  q.answer = normalize(q, d.answer)
  if (d.answer.trim() && !q.answer) throw Error('答案与题型或选项不符，请检查。没有答案可留空')
  if (!q.answer) q.source = '待补充'
  else if (q.answer !== original?.answer || q.kind !== original?.kind) q.source = '手动'
  if (q.explanation !== original?.explanation) q.explanationSource = q.explanation ? '手动' : undefined
  const pending = paper.pending?.filter((b) => b.key !== block?.key)
  const questions = qs
    .filter((item) => item.id !== q.id)
    .concat(q)
    .sort((a, b) => a.no - b.no)
  return { paper: { ...paper, pending }, question: q, questions }
}
