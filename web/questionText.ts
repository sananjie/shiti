import { subjective, type TableRow } from './model.ts'

interface Block {
  no: number
  kind: string
  points: string
  body: string
  raw: string
  row?: TableRow
}
const kindNames: Record<string, string> = {
  单项选择: '单选题',
  单项: '单选题',
  单选: '单选题',
  单选择: '单选题',
  多项选择: '多选题',
  多项: '多选题',
  多选: '多选题',
  不定项选择: '多选题',
  判断: '判断题',
  是非: '判断题',
  填空: '填空题',
  选择: '选择题',
  问答: '简答题',
  简答: '简答题',
  论述: '论述题',
  编程: '编程题',
  计算: '计算题',
  证明: '证明题',
  材料分析: '材料分析题',
  分析: '材料分析题',
  名词解释: '名词解释题',
  大: '解答题',
  主观: '解答题',
  解答: '解答题',
}
function alias(name: string) {
  const label = name.replace(/\s/g, '').replace(/题$/, '')
  return Object.hasOwn(kindNames, label) ? kindNames[label] : name
}
const type =
  /^[【[(（]?\s*((?:[单多]\s*(?:项\s*)?选\s*择|不定项选择|单选|多选|判断|是非|填空|选择|大(?=题)|主观(?=题)|证明(?=题)|材料分析(?=题)|分析(?=题)|简答|问答|论述|计算(?=题)|编程(?=题)|解答(?=题)|名词解释)(?:\s*题|(?=[】\])）:：\s]|$)))\s*[】\])）:：]?\s*/
const section =
  /^(?:[一二三四五六七八九十百]+[.、．]\s*|第[一二三四五六七八九十\d]+部分\s*)?([单多]项选择|不定项选择|单选|多选|判断|是非|填空|选择|简答|问答|论述|计算|编程|解答|大|主观|证明|材料分析|分析|名词解释)题(?:\s*[（(:：].*)?$/
const numbered =
  /^(?:(\d{1,6})\s*(?:[.．](?!\d)|[、)）])|第\s*(\d{1,6})\s*题[.、:：]?|[(（](\d{1,6})[)）])\s*/
function cleanLine(line: string) {
  return line
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-+*]\s+(?:\[[ xX]\]\s*)?)/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trimEnd()
}
// Split only recognizable labels, leaving code and ordinary decimal numbers in the body intact.
function tidyBody(body: string, kind: string) {
  const normalized = body
    .replace(/\u3000/g, ' ')
    .replace(/【(正确答案|参考答案|答案|解析|答案解析|试题解析|题目解析)】[：:]?/g, '\n$1：')
    .replace(/[ \t]+((?:正确答案|参考答案|答案|解析|答案解析|试题解析|题目解析)\s*[:：])/g, '\n$1')
    .replace(/^[ \t]*(正确答案|参考答案|答案|解析|答案解析|试题解析|题目解析)[ \t]+([:：])/gm, '$1$2')
  if (subjective(kind)) return normalized.trim()
  return normalized
    .replace(/(^|[ \t]+)[(（]([A-H])[)）]/gm, '$1$2.')
    .replace(
      /(^|[ \t]+)([Ａ-Ｈ])([.．、:：)）])/gm,
      (_, ws, l, p) => ws + String.fromCharCode(l.charCodeAt(0) - 65248) + p,
    )
    .replace(/[ \t]+(?=[A-H][.．、:：)）])/g, '\n')
    .replace(/^([AＡ][.．、][^\n]*)$/gm, (line) =>
      line.replace(/([\u4e00-\u9fff\d])(?=[B-H][.．、])/g, '$1\n'),
    )
    .trim()
}
export function tableBlocks(rows: TableRow[]): Block[] {
  return rows.map((row, i) => {
    const no = Number(row.no || i + 1)
    const kind = alias(row.kind)
    const points = row.points.replace(/分$/, '').trim()
    const body = [
      row.stem,
      ...row.options.map((v, j) => String.fromCharCode(65 + j) + '. ' + v),
      row.answer && '答案：' + row.answer,
      row.explanation && '解析：' + row.explanation,
    ]
      .join('\n')
      .trim()
    return {
      no,
      kind,
      points,
      row,
      body,
      raw:
        (row.no || i + 1) +
        '.' +
        (row.kind || '未标题型') +
        (points ? ' (' + points + '分)' : '') +
        '\n' +
        body,
    }
  })
}
export function textBlocks(text: string) {
  const blocks: Block[] = []
  // Preserve the established rain-classroom parser and its original line breaks for code exercises.
  const rain =
    /^(?:试卷得分|本题得分|[ \t]*\d+\s*\/\s*\d+\s*题)/m.test(text) &&
    /^\s*\d+[.、．][ \t]*[\u4e00-\u9fa5]{1,8}题/m.test(text)
  if (rain) {
    const headers = [
      ...text.matchAll(
        /^[ \t]*(\d+)[.．、][ \t]*([\u4e00-\u9fa5]{1,8}题)[ \t]*(?:[（(][ \t]*([\d.]+)[ \t]*分[ \t]*[)）])?[ \t]*/gm,
      ),
    ]
    for (const [i, h] of headers.entries()) {
      const end = headers[i + 1]?.index
      blocks.push({
        no: Number(h[1]),
        kind: alias(h[2]),
        points: h[3],
        raw: text.slice(h.index, end).trim(),
        body: text.slice(h.index! + h[0].length, end).trim(),
      })
    }
    return { head: text.slice(0, headers[0]?.index), blocks }
  }
  const head: string[] = []
  let group = ''
  let current: Block | undefined
  let fenced = false
  const flush = () => {
    if (current) {
      current.raw = current.raw.trim()
      current.body = tidyBody(current.body, current.kind)
      blocks.push(current)
      current = undefined
    }
  }
  for (const original of text.split('\n')) {
    if (/^\s*\x60{3}/.test(original)) {
      fenced = !fenced
      if (current) current.raw += '\n' + original
      continue
    }
    const line =
      fenced || (current && subjective(current.kind) && /^\s*[-+*>]\s+/.test(original))
        ? original
        : cleanLine(original)
    const part =
      !fenced &&
      line
        .trim()
        .replace(
          /^(?:[一二三四五六七八九十]+[.、．]\s*)(?:解答下列各题|应用题或证明题)(?=[（(]|$)/,
          '解答题',
        )
        .match(section)
    if (part) {
      if (current && !current.body.trim() && !current.kind) {
        current.kind = alias(part[1])
        current.raw += '\n' + original
      } else {
        flush()
        group = alias(part[1])
      }
      continue
    }
    const header = !fenced && line.trimStart().match(numbered)
    if (!header) {
      if (current) {
        current.raw += '\n' + original
        current.body += '\n' + line
      } else if (!blocks.length && line.trim() && !group) head.push(line.trim())
      continue
    }
    // Parenthesized subproblems belong to the preceding open response.
    if (current && header[3] && /^(解答|证明|计算|简答|论述|材料分析|编程)题$/.test(current.kind)) {
      current.raw += '\n' + original
      current.body += '\n' + original
      continue
    }
    flush()
    let remaining = line.trimStart().slice(header[0].length)
    const explicit = remaining.match(type)
    if (explicit) remaining = remaining.slice(explicit[0].length)
    const score = remaining.match(/^[（(]\s*([\d.]+)\s*分\s*[)）]\s*/)
    if (score) remaining = remaining.slice(score[0].length)
    current = {
      no: Number(header[1] || header[2] || header[3]),
      kind: explicit ? alias(explicit[1]) : group,
      points: score?.[1] || '',
      raw: original,
      body: remaining,
    }
  }
  flush()
  return { head: head.join('\n'), blocks }
}
export function inferKind(body: string, key: string, hasOptions: boolean) {
  if (hasOptions || /^\s*A(?:[.．、)）:：]|\s|$)/m.test(body)) {
    return /^[A-H]{2,}$/i.test(key.replace(/[，,、\s]/g, '')) ? '多选题' : '单选题'
  }
  if (/^(正确|错误|对|错|√|×|true|false)$/i.test(key.trim())) return '判断题'
  if (/_{2,}|＿{2,}/.test(body)) return '填空题'
  if (/^(?:请)?(?:证明|求证)/.test(body)) return '证明题'
  if (/^(?:请)?(?:计算|求解|求下列|求函数|解方程|解下列)/.test(body)) return '计算题'
  if (/^(?:请)?(?:简述|简答|简要说明|回答下列)/.test(body)) return '简答题'
  if (/^(?:请)?(?:论述|试论)/.test(body)) return '论述题'
  if (/^(?:已知|设[\sA-Za-z]|如图|若).*(?:求|证明)/s.test(body)) return '解答题'
  return ''
}
