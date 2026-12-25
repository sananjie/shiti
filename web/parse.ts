import type { InputText, Question, Scan, History, Kind } from './model.ts'
import { normalize, types, written, subjective } from './model.ts'

import { inferKind, tableBlocks, textBlocks } from './questionText.ts'
import { hasLetter, letterWarning } from './review.ts'

export async function readTxt(file: File) {
  const raw = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    return new TextDecoder('gb18030').decode(raw)
  }
}
function subjectName(path: string) {
  const name = path.split('/').at(-2) || '未分类'
  return name
    .replace(/计网复习题$/, '计算机网络')
    .replace(/计原学习资料$/, '计算机组成原理')
    .replace(/^java复习卷子$/i, 'Java')
}
function unpack(body: string, kind: Kind) {
  if (kind === '判断题') {
    const stem = body.replace(
      /(?:^|\n)\s*A[.．、:：)）]?\s*(?:正确|对|错误|错|√|×)\s*B[.．、:：)）]?\s*(?:正确|对|错误|错|√|×)\s*$/,
      '',
    )
    return { stem: stem.trim(), options: [] }
  }
  if (written(kind))
    return {
      stem: kind === '填空题' ? body.trim().replaceAll('未作答', '______') : body.trim(),
      options: [],
    }
  // Only accept labels in order. A single "B" may itself be the text for option C.
  const matches = [...body.matchAll(/^[ \t]*([A-H])(?:[.、．:：)）][ \t]*|[ \t]+(?=\S)|[ \t]*$)/gm)]
  const marks: RegExpMatchArray[] = []
  for (const m of matches) {
    if (m[1] !== String.fromCharCode(65 + marks.length)) continue
    const prev = marks.at(-1)
    if (prev && !body.slice(prev.index! + prev[0].length, m.index).trim()) continue
    marks.push(m)
  }
  const stem = body.slice(0, marks[0]?.index).trim()
  const options = marks.map((m, i) => body.slice(m.index! + m[0].length, marks[i + 1]?.index).trim())
  if (options.length < 2 || options.some((o) => !o)) throw Error('无法完整识别选项')
  return { stem, options }
}

export async function scan(input: InputText): Promise<Scan> {
  if (input.prepared)
    return {
      ...input.prepared,
      paper: { ...input.prepared.paper, subject: input.subject || subjectName(input.path) },
    }
  const path = input.path.replaceAll('\\', '/')
  const file = path.split('/').at(-1)!
  const text = input.text
    .replace(/\r\n?/g, '\n')
    .replace(/[\uFEFF\u200e\u200f\u200b]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim()
  // Two formula sheets can have identical surrounding text and different images.
  const source =
    input.figures && input.files?.[0]
      ? await input.files[0].arrayBuffer()
      : new TextEncoder().encode(input.figures ? text + JSON.stringify(input.figures) : text)
  const bytes = await crypto.subtle.digest('SHA-256', source)
  const id = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24)
  const { head, blocks: headings } = input.rows
    ? { head: '', blocks: tableBlocks(input.rows) }
    : textBlocks(text)
  const title =
    input.title || (input.pasted ? head.split('\n')[0]?.trim() : '') || file.replace(/\.[^.]+$/, '')
  const paper: Scan['paper'] = {
    id,
    title: title || file,
    subject: input.subject?.trim() || subjectName(path),
    file,
    added: Date.now(),
    pending: [],
  }
  const out: Scan = { paper, questions: [], notices: [], failed: 0, skipped: '' }
  if (input.files) out.files = input.files
  out.warnings = input.warnings
  if (input.recognition) out.risk = input.recognition.alerts
  if (input.issue || !text) {
    out.skipped = input.issue || '文件为空，没有可读取的文字。'
    out.unreadable = true
    return out
  }
  if (!headings.length) {
    out.skipped = /试卷得分/.test(head)
      ? '只有成绩摘要，缺少试题正文'
      : '未识别题号。请按「1. 题干」分题，或在详情中对照原文补录。'
    out.rawText = text
    return out
  }
  const counts = head.match(/(?:^|\n)\s*(\d+)\s*\/\s*(\d+)\s*题/)
  const expected =
    input.rows?.length ??
    (input.recognition?.single ? input.recognition.pages : counts ? Number(counts[2]) : null)
  if (expected !== null) {
    paper.expected = expected
    paper.expectedSource = input.rows
      ? '按表格数据行预计'
      : input.recognition?.single
        ? '按一页一题预计'
        : '卷头标注'
  }
  if (expected !== null && expected !== headings.length)
    out.notices.push(
      (input.recognition?.single ? '按页预计 ' : '卷头共 ') +
        expected +
        ' 题，检测到 ' +
        headings.length +
        ' 个题号，请核对遗漏',
    )
  if (expected === null) out.notices.push('没有声明总题数，请核对是否完整')
  const numbers = new Set<number>()
  for (const [i, h] of headings.entries()) {
    const { no, row, raw, body: block } = h
    const tags = input.figures && raw.match(/〔图\d+〕/g)?.filter((tag) => input.figures![tag])
    const figures = tags?.length
      ? Object.fromEntries(tags.map((tag) => [tag, input.figures![tag]]))
      : undefined
    const match = row
      ? undefined
      : block.match(/^(?:正确答案|参考答案|答案)\s*[:：]\s*(?:填空1\s*[:：]\s*)?([^\n]+)/m)
    let key = row?.answer ?? (match?.[1].split(/[（(]少选/)[0] || '')
    const body =
      row?.stem ??
      block.split(/^(?:本题得分|正确答案|参考答案|答案|解析|答案解析|试题解析|题目解析)[ \t]*[:：]/m)[0]
    const inferred = !h.kind || h.kind === '选择题'
    const kind = (
      inferred
        ? inferKind(body, key, !!row?.options.length) ||
          (input.recognition?.single && !h.kind && body.trim() ? '解答题' : '')
        : h.kind
    ) as Kind
    try {
      if (!Number.isSafeInteger(no) || no < 1) throw Error('题号应为正整数')
      if (!kind) throw Error('无法判断题型，请人工选择')
      if (!types.includes(kind)) throw Error('暂不支持' + kind)
      if (numbers.has(no)) throw Error('题号重复')
      const scoreMatch = block.match(/^本题得分\s*[：:]\s*([\d.]+)\s*分/m)
      const points = Number(h.points || 0)
      const score = scoreMatch ? Number(scoreMatch[1]) : undefined
      if (!Number.isFinite(points) || points < 0 || (score !== undefined && !Number.isFinite(score)))
        throw Error('分值格式异常')
      const explicitlyBlank =
        counts?.[1] === '0' || new RegExp('(?:^|\\n)' + no + '\\s*\\n未答(?:\\n|$)').test(head)
      const history: History = explicitlyBlank
        ? '未答'
        : score === undefined || !points
          ? '未知'
          : score >= points
            ? '答对'
            : '答错'
      if (subjective(kind) && !row && match) {
        key = block
          .slice(match.index! + match[0].length - match[1].length)
          .split(/^(?:本题得分|解析|答案解析|试题解析|题目解析)[ \t]*[:：]/m)[0]
          .trim()
      }
      if (kind === '判断题' && /^[AB]$/i.test(key.trim())) {
        const pair = body.match(
          /(?:^|\n)\s*A[.．、:：)）]?\s*(正确|对|错误|错|√|×)\s*B[.．、:：)）]?\s*(正确|对|错误|错|√|×)\s*$/,
        )
        if (pair) key = pair[key.trim().toUpperCase() === 'A' ? 1 : 2]
      }
      const { stem, options } = row ? { stem: row.stem, options: row.options } : unpack(body, kind)
      if (!stem) throw Error('题干为空')
      if (kind === '单选题' || kind === '多选题') {
        if (options.length < 2 || options.some((v) => !v)) throw Error('选项缺失，请补全或移除空行')
      } else if (options.length) throw Error('题型与选项不符，请核对')
      const explanation =
        row?.explanation ??
        (block.match(/^(?:答案|试题|题目)?解析[ \t]*[:：]\s*([\s\S]+)/m)?.[1].trim() || '')
      const q: Question = {
        figures,
        id: id + '-' + no,
        paperId: id,
        no,
        kind,
        stem,
        options,
        points,
        score,
        history,
        answer: '',
        source: '待补充',
        explanation,
        explanationSource: explanation ? '原卷' : undefined,
        raw,
        note: '',
        favorite: false,
        unsure: false,
      }
      const notes: string[] = []
      if (inferred && !key) notes.push('未标明题型，已推断为' + kind + '，请核对')
      if ((!figures && /如[下上]?图|图中|下图|下表/.test(stem)) || raw.includes('〔图片未读取〕'))
        notes.push('题目可能缺图或表')
      if (hasLetter(stem)) notes.push(letterWarning)
      if (/填空2\s*[:：]/.test(block)) notes.push('多空题，请人工核对')
      else
        q.answer = normalize(
          q,
          kind === '判断题' && /^(true|false)$/i.test(key.trim())
            ? key.trim().toLowerCase() === 'true'
              ? '正确'
              : '错误'
            : key,
        )
      if (q.answer) q.source = '原卷'
      else if (key) notes.push('答案格式待核对')
      if (
        options.some((o) => / [A-E][\u4e00-\u9fa5]/.test(o)) ||
        (input.ocr === 'recognized' && options.some((o) => /\n\s*[A-Ha-hn<＜][.、\s]/.test(o)))
      )
        notes.push('可能有合并选项')
      if (input.ocr === 'recognized' && (/[�□]{2,}/.test(stem) || !/[\p{L}\p{N}]/u.test(stem)))
        notes.push('题干疑似乱码')
      if (
        input.ocr === 'recognized' &&
        /\p{Script=Han}/u.test(stem) &&
        options.some((o) => /[A-Z]{12,}/.test(o))
      )
        notes.push('选项疑似乱码')
      q.note = notes.join('，')
      if (q.note) out.notices.push('第 ' + no + ' 题 · ' + q.note)
      out.questions.push(q)
      numbers.add(no)
    } catch (e) {
      out.failed++
      const reason = e instanceof Error ? e.message : '内容无法识别'
      paper.pending!.push({
        figures,
        key: 'failed-' + i,
        no: Number.isSafeInteger(no) && no > 0 ? no : i + 1,
        kind: kind || '未标题型',
        reason,
        raw,
      })
      out.notices.push('第 ' + (Number.isSafeInteger(no) && no > 0 ? no : i + 1) + ' 题 · ' + reason)
    }
  }
  if (!out.questions.length) out.skipped = '没有可录入的题目'
  return out
}
export async function scanBatch(inputs: InputText[], existing: string[]) {
  const seen = new Set(existing)
  const items = await Promise.all(inputs.map(scan))
  for (const s of items) {
    if (s.unreadable) continue
    if (seen.has(s.paper.id)) s.skipped = '重复试卷，跳过'
    else seen.add(s.paper.id)
  }
  return items
}
