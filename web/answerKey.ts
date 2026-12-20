import { written, normalize, type InputText, type Proposal, type Question } from './model.ts'

type Entry = { no: number; answer: string; explanation: string }
const numbered = /^(?:第\s*(\d+)\s*题\s*[.、．:：]?|[（(](\d+)[）)]|(\d+)(?:[.、．:：)）]|\s+))\s*(.*)$/
const explanationLabel = /(?:【(?:答案|试题|题目)?解析】\s*[:：]?|(?:答案|试题|题目)?解析\s*[:：])/
const answerLabel = /^(?:【(?:正确|参考|标准)?答案】\s*[:：]?|(?:正确|参考|标准)?答案\s*[:：])\s*/

function textEntries(text: string, explain: boolean, warnings: string[]) {
  const entries: Entry[] = []
  const lines = text.replaceAll('**', '').replace(/\r\n?/g, '\n').split('\n')
  let last: Entry | undefined
  for (const [i, raw] of lines.entries()) {
    const line = raw
      .trim()
      .replace(/^#+\s*/, '')
      .replace(/^(?:参考|标准|正确)?答案\s*[:：]\s*(?=\d)/, '')
    if (!line || /^(?:参考|标准|正确)?答案(?:与解析)?[:：]?$/.test(line)) continue
    // A range must supply exactly one answer per number. Never shift later answers into gaps.
    const range = line.match(/^(\d+)\s*[-—~～至]\s*(\d+)[\s:：.、]+([a-hA-H√×对错,\s，、]+)$/)
    if (range) {
      last = undefined
      const keys = range[3].replace(/[,\s，、]/g, '')
      if (+range[2] - Number(range[1]) + 1 !== keys.length) {
        warnings.push('第 ' + (i + 1) + ' 行的题号范围与答案数量不符，整行跳过。')
        continue
      }
      for (const [n, answer] of [...keys].entries())
        entries.push({ no: Number(range[1]) + n, answer, explanation: '' })
      continue
    }
    const note = line.match(explanationLabel)
    if (note?.index === 0 && last) {
      // A separate 解析 line disambiguates the preceding fill-in value from prose.
      if (!last.answer && last.explanation) last.answer = last.explanation.trim()
      last.explanation = line.slice(note[0].length).trim()
      continue
    }
    // Compact choice keys may share a line. Leave decimal numbers in fill-ins intact.
    const parts = note
      ? [line]
      : line.split(/[\s;；]+(?=(?:第\s*\d+\s*题|\d+[.、．:：)）](?!\d))\s*(?:[A-Ha-h√×对错]|正确|错误))/)
    for (const part of parts) {
      const match = part.match(numbered)
      if (!match) {
        if (last && (last.explanation || explain)) {
          last.explanation += '\n' + part
        } else warnings.push('第 ' + (i + 1) + ' 行未找到明确的题号，已跳过。')
        continue
      }
      const no = Number(match[1] || match[2] || match[3])
      const value = match[4].trim()
      const split = value.match(explanationLabel)
      const answer = value.slice(0, split?.index).replace(answerLabel, '').trim()
      const onlyExplanation =
        explain &&
        !split &&
        !answerLabel.test(value) &&
        !/^([a-hA-H][，,、\s]*){1,8}$|^(正确|错误|对|错|√|×)$/.test(value)
      last = {
        no,
        answer: onlyExplanation ? '' : answer,
        explanation: split
          ? value.slice(split.index! + split[0].length).trim()
          : onlyExplanation
            ? value
            : '',
      }
      entries.push(last)
    }
  }
  return entries
}

function normalized(q: Question, value: string) {
  if (written(q.kind)) return normalize(q, value)
  const key = value.normalize('NFKC').trim()
  if (q.kind === '判断题') {
    if (/^(?:true|t|✓|✔)$/i.test(key)) return '正确'
    if (/^(?:false|f|✗|✘)$/i.test(key)) return '错误'
  }
  return normalize(q, key)
}

// The caller supplies exactly one paper. IDs come from the local database, never from the file.
export function matchKey(input: InputText, questions: Question[], explain = false) {
  const warnings = [...(input.warnings || [])]
  if (input.issue) throw Error(input.issue)
  if (new Set(questions.map((q) => q.paperId)).size > 1) throw Error('请选择一套试卷再进行题号匹配。')
  const entries = input.rows
    ? input.rows.map((r) => ({ no: Number(r.no), answer: r.answer, explanation: r.explanation }))
    : textEntries(input.text, explain, warnings)
  const rows: Proposal[] = []
  const byNumber = new Map(questions.map((q) => [q.no, q]))
  const counts = new Map<number, number>()
  for (const e of entries) counts.set(e.no, (counts.get(e.no) || 0) + 1)
  for (const [i, e] of entries.entries()) {
    if (!Number.isSafeInteger(e.no) || e.no <= 0) {
      warnings.push('第 ' + (i + 1) + ' 条缺少有效题号，已跳过。')
      continue
    }
    const prefix = '第 ' + e.no + ' 题 · '
    if (counts.get(e.no)! > 1) {
      warnings.push(prefix + '题号重复，已跳过这一题的全部答案。')
      counts.set(e.no, 0)
      continue
    }
    if (!counts.get(e.no)) continue
    const q = byNumber.get(e.no)
    if (!q) {
      warnings.push(prefix + '当前试卷中没有这道题。')
      continue
    }
    const key = normalized(q, e.answer)
    if (q.answer && e.answer && key !== q.answer) {
      warnings.push(prefix + '与已有答案冲突，保留原答案。')
      continue
    }
    if (explain) {
      if (!q.answer || q.explanation || !e.explanation.trim()) {
        warnings.push(prefix + '缺少参考答案、文件解析为空或已有解析，已跳过。')
        continue
      }
    } else if (q.answer || !key) {
      warnings.push(prefix + (q.answer ? '已有参考答案，已跳过。' : '答案为空或与题型、选项不符。'))
      continue
    }
    rows.push({
      q,
      answer: explain ? q.answer : key,
      explanation: q.explanation ? '' : e.explanation.trim(),
      selected: false,
      explainOnly: explain,
    })
  }
  const matched = new Set(rows.map((r) => r.q.id))
  const missing = questions
    .filter((q) => (explain ? q.answer && !q.explanation : !q.answer) && !matched.has(q.id))
    .map((q) => q.no)
  return { rows, warnings, missing }
}
