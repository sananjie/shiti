import { countWarning } from './review.ts'
import type { InputText, Scan } from './model.ts'

export type PageText = { text: string; confidence?: number; framed?: boolean; incomplete?: boolean }
export type Recognition = NonNullable<InputText['recognition']>

// Never merge a page of phone controls into the last option of the preceding question.
const clock = /^(?:[≡‹〈《<·•]+\s*)?(?:[01]?\d|2[0-3])\s*[:：]\s*[0-5]\d(?!\d)/
const navigation =
  /^(?:[全加<>《〈‹»∨∧△▽⌃⌄^\/\\vVAa、_\s]+\s*)?(?:上一题|下一题|上题|下题|答题卡|返回列表|提交试卷|提交答卷|交卷|返回上一页)(?:[>》›〈‹∨∧△▽⌃⌄^\/\\vVAa、_\s\d]*)$/
const titleBar = /^[<《〈‹]+\s*(?:测试|考试|答题|练习|作业|测验)(?:[\s.。的本\w]{0,12})?$/
const icon = /^[~↑↓←→∧∨⌃⌄△▽><《》‹›+\/\\|_=·•]{1,4}$/
const typed =
  /^(?:第\s*)?(\d{1,5})\s*(?:题\s*)?[.,，．。、:：)）]?\s*([单多](?:项)?选(?:择)?|判断|填空|问答|简答|解答|计算|论述|证明|编程|材料分析|名词解释|主观)题/
const numbered = /^(?:第\s*(\d{1,5})\s*题[.、:：]?|(\d{1,5})\s*[.．。、)）](?!\d))\s*/
const option = /^([A-Ha-h])(?:[.．。、:：)）]\s*|\s+|(?=[\u3400-\u9fff])|$)/
const privateLabel =
  '(?:考生姓名|学生姓名|姓名|学号|准考证号|考生号|身份证号|手机号码?|联系电话|电子邮箱|邮箱)'
const pii = new RegExp(
  privateLabel + '\\s*[:：]\\s*(?:(?!' + privateLabel + '\\s*[:：])[\\w.@+\\-\\u3400-\\u9fff*])+',
  'g',
)
const bad =
  /[\uFFFD]|[□▢]{2,}|(?:[|\\~%$@&^]{3,})|(?:^|\n)\s*\d{1,2}[:：]\d\d\s+[^\n]{0,36}(?:\n|$)|(?:^|\n)[^\n]{0,6}(?:下一题|上一题|答题卡)\s*(?:\n|$)/

// Restore a damaged label only at a line boundary in an ordered sequence.
// A solitary "n" or a comparison operator inside a formula isn't evidence of a choice.
export function tidyChoices(lines: string[], phone: boolean, judge = false) {
  let next = 0
  const expected = judge ? 'AB' : 'ABCDEFGH'
  return lines.map((line, i) => {
    if (typed.test(line)) {
      next = 0
      return line
    }
    if (next >= expected.length) return line
    let s = line.replace(/^[Ａ-Ｈａ-ｈ]/, (c) => c.normalize('NFKC'))
    const label = expected[next]
    if (phone) {
      const ahead = lines.slice(i + 1, i + 4).join('\n')
      if (label === 'A' && /^B[\s.、]/im.test(ahead)) s = s.replace(/^4A?\s+(?=\p{Script=Han})/u, 'A ')
      if (label === 'B' && /^C[\s.、]/im.test(ahead)) s = s.replace(/^8\s+(?=\p{Script=Han})/u, 'B ')
      if (label === 'C' && /^[Ddn][\s.、]/m.test(ahead))
        s = s.replace(/^[<＜]\s+(?=\p{Script=Han})/u, 'C ')
      if (label === 'D') s = s.replace(/^[np]\s+(?=\p{Script=Han})/u, 'D ')
      s = s.replace(/^([A-Ha-h])_\s*/, '$1. ')
    }
    const mark = s.match(option)
    if (!mark || mark[1].toUpperCase() !== label) return line
    if (mark[1] !== label && !phone && !/^[a-h][.、．]/.test(s)) return line
    next++
    return label + '. ' + s.slice(mark[0].length)
  })
}

// Existing imported OCR questions have lost their pixel coordinates. Only suggest
// a split when the stored labels still form an unambiguous sequence.
export function suggestSplit(stem: string, options: string[]) {
  const lines = options
    .flatMap((value, i) => (String.fromCharCode(65 + i) + '. ' + value).split('\n'))
    .map((s) => s.trim())
    .filter((s) => s && !navigation.test(s))
  const parts: string[] = []
  for (const line of tidyChoices(lines, true)) {
    if (line.startsWith(String.fromCharCode(65 + parts.length) + '. ')) parts.push(line.slice(3))
    else if (parts.length) parts[parts.length - 1] += '\n' + line
    else return
  }
  if (parts.length <= options.length || parts.length > 8 || parts.some((o) => !o.trim())) return
  const body = stem.split('\n')
  while (
    body.length > 1 &&
    (titleBar.test(body[0].trim()) ||
      icon.test(body[0].trim()) ||
      /^[（(]\s*\d+\s*分\s*[)）][\s~+©#»=号另申昌所日旧拉志中v上届，。]*$/.test(body[0].trim()))
  )
    body.shift()
  return { stem: body.join('\n').trim() || stem, options: parts }
}

function cleanPage(
  page: PageText,
  single: boolean,
  meta: Recognition,
  pos: number,
  missing: Set<number>,
) {
  const lines = page.text
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
  const firstType = lines.findIndex((x) => typed.test(x))
  const start =
    single && firstType >= 0 ? firstType : lines.findIndex((x) => typed.test(x) || numbered.test(x))
  if (page.framed) meta.framed = (meta.framed || 0) + 1
  if (page.incomplete) meta.alerts.push('第 ' + pos + ' 页有选项未读出，请对照原图')
  const phone =
    page.framed ||
    lines.slice(0, 5).some((x) => clock.test(x) || titleBar.test(x)) ||
    lines.slice(-4).some((x) => navigation.test(x))
  const kept: string[] = []
  for (const [i, original] of lines.entries()) {
    const lineSafe = original
      .replace(pii, () => {
        meta.masked++
        return ''
      })
      .trim()
    if (!lineSafe) continue
    const leading = i < start || (start < 0 && i < 3)
    const trailing = i >= lines.length - 4
    if (
      (leading && (clock.test(original) || titleBar.test(original))) ||
      ((trailing || leading) && navigation.test(original)) ||
      (phone && trailing && /^(?:全|[vV])$/.test(original) && i === lines.length - 1) ||
      ((phone || single) &&
        start >= 0 &&
        i < start &&
        typed.test(lines[start]) &&
        original.length < 32 &&
        !/[。？?]|材料|阅读|已知/.test(original)) ||
      ((phone || single) &&
        (trailing || leading || i === start + 1) &&
        icon.test(original) &&
        !/(?:证明|解答|计算|编程)题/.test(lines[start] || ''))
    ) {
      meta.removed++
      continue
    }
    const line = lineSafe
      .replace(typed, '$1. $2题')
      .replace(
        /^(\d+\. \S+题)\s*[(（]\s*([lI|1\d.]+)\s*(?:分|73)\s*[)）]\s*[=≡]?\s*/,
        (_, h: string, n: string) => h + ' (' + n.replace(/[lI|]/g, '1') + '分) ',
      )
    const clean =
      phone || single
        ? line.replace(
            /^(\d+\. (?:[单多](?:项)?选(?:择)?|判断)题 \([\d.]+分\))\s*[~+©#»=号另申昌所日旧拉志中v上届，。\s]*$/,
            '$1',
          )
        : line
    if (clean.trim() !== line.trim()) meta.removed++
    kept.push(clean.trimEnd())
  }
  const heading = kept.findIndex((x) => typed.test(x) || numbered.test(x))
  const qhead = kept[heading] || ''
  const objective = /选(?:择)?题|判断题/.test(qhead)
  if (objective || (!/题/.test(qhead) && kept.some((x) => /^A[.、\s]/.test(x)))) {
    const body = kept.splice(Math.max(0, heading + 1))
    kept.push(...tidyChoices(body, !!phone || single, /判断题/.test(qhead)))
  }
  let out = kept.join('\n').trim()
  if (page.framed && objective)
    out = out.replace(/([\p{Script=Han}，、])\n(?=[\p{Script=Han}，。])/gu, '$1')
  if (!out) meta.alerts.push('第 ' + pos + ' 页没有识别到正文')
  else if (page.confidence !== undefined && page.confidence < 58)
    meta.alerts.push('第 ' + pos + ' 页识别可信度偏低')
  if (!out || !single) return out
  if (kept.filter((x) => typed.test(x)).length > 1) {
    meta.alerts.push('第 ' + pos + ' 页有多个题号，保留分题')
    return out
  }
  // Keep complete subproblems in math questions. Fill in a missing header only in single-question mode.
  if (heading === 0) return out
  if (heading > 0) {
    // Keep real introductory material on this page rather than attaching it to the previous one.
    const intro = kept.slice(0, heading).join('\n')
    const h = qhead.match(typed) ?? qhead.match(numbered)!
    meta.alerts.push('第 ' + pos + ' 页的题号前有文字，请核对')
    return [h[0].trim(), intro, qhead.slice(h[0].length), ...kept.slice(heading + 1)].join('\n')
  }
  missing.add(pos)
  const kind =
    /^(?:[单多]选|判断|填空|解答|计算|证明|简答|论述|问答)题/.test(out) || /^A[.、\s]/m.test(out)
      ? ''
      : '解答题\n'
  return pos + '. ' + kind + out
}

export function prepareRecognition(pages: PageText[], forceSingle = false) {
  const evidence = pages.filter(
    (p) =>
      p.framed ||
      p.text
        .split('\n')
        .some((l) => clock.test(l.trim()) || titleBar.test(l.trim()) || navigation.test(l.trim())),
  )
  const single = forceSingle || (evidence.length > 0 && evidence.length * 2 >= pages.length)
  const meta: Recognition = {
    pages: pages.length,
    removed: 0,
    masked: 0,
    single,
    original: pages.map((p) => p.text).join('\n\n'),
    alerts: [],
  }
  const missing = new Set<number>()
  const parts = pages.map((p, i) => cleanPage(p, single, meta, i + 1, missing))
  if (single) {
    const originalNos = parts.map((x) => Number(x.match(numbered)?.slice(1).find(Boolean)))
    // A screenshot set can contain several complete quizzes, each starting its
    // own numbering. Only renumber the entire set for a verified, repeating run.
    const size = originalNos.indexOf(originalNos[0], 1)
    if (
      size > 1 &&
      parts.length % size === 0 &&
      !missing.size &&
      pages.every((p) => p.framed) &&
      originalNos.every((no, i) => no === (originalNos[0] === 1 ? (i % size) + 1 : size - (i % size)))
    ) {
      meta.groups = parts.length / size
      return {
        text: parts.map((part, i) => part.replace(numbered, i + 1 + '. ')).join('\n\n'),
        recognition: meta,
      }
    }
    const reserved = new Set(originalNos.filter((_, i) => !missing.has(i + 1)))
    const seen = new Set<number>()
    parts.forEach((s, i) => {
      const n = originalNos[i]
      if (!s || !Number.isFinite(n)) return
      if (!missing.has(i + 1) && n > 0 && !seen.has(n)) {
        seen.add(n)
        return
      }
      let next = i + 1
      while (reserved.has(next) || seen.has(next)) next++
      seen.add(next)
      meta.alerts.push(
        '第 ' +
          (i + 1) +
          (missing.has(i + 1) ? ' 页缺少题号，已补为 ' : ' 页题号 ' + n + ' 重复或无效，改为 ') +
          next,
      )
      parts[i] = s.replace(numbered, next + '. ')
    })
  }
  return { text: parts.filter(Boolean).join('\n\n'), recognition: meta }
}

export interface ImportIssue {
  message: string
  questionId?: string
  blockKey?: string
  page?: number
}

export function importIssues(scan: Scan) {
  const { paper, questions } = scan
  const issues: ImportIssue[] = (scan.risk || []).map((message) => ({
    message,
    page: Number(message.match(/^第 (\d+) 页/)?.[1]) || undefined,
  }))
  if (bad.test(paper.title) || clock.test(paper.title))
    issues.push({ message: '标题疑似手机状态栏，请核对「' + paper.title + '」' })
  for (const block of paper.pending || [])
    issues.push({ message: '第 ' + block.no + ' 题未识别 · ' + block.reason, blockKey: block.key })
  const count = countWarning(paper, questions)
  if (count) issues.push({ message: count })
  for (const q of questions) {
    const fields: [string, string][] = [
      ['题干', q.stem],
      ['参考答案', q.answer],
      ['解析', q.explanation],
    ]
    q.options.forEach((option, i) => fields.push(['选项 ' + String.fromCharCode(65 + i), option]))
    const where = fields.filter(([, text]) => bad.test(text)).map(([name]) => name)
    const reason = where.length
      ? where.join('、') + '含疑似乱码或界面文字'
      : /可能有合并选项/.test(q.note)
        ? '可能有选项粘连'
        : q.note.match(/题干疑似乱码|选项疑似乱码/)?.[0]
    if (reason) issues.push({ message: '第 ' + q.no + ' 题 · ' + reason, questionId: q.id })
  }
  return issues
}

export function importRisks(scan: Scan) {
  return importIssues(scan).map((issue) => issue.message)
}
