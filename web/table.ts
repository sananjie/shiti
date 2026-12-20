import type { InputText, TableRow } from './model.ts'

export const exampleCsv =
  '\uFEFF' +
  [
    '题号,题型,题干,A,B,C,D,答案,解析,分值',
    '1,单选题,1 + 1 等于多少？,1,2,3,4,B,两个 1 相加得 2。,2',
    '2,多选题,哪些是偶数？,2,3,4,5,"A,C",2 和 4 可以被 2 整除。,3',
    '3,判断题,0 是偶数。,,,,,正确,0 除以 2 余数为 0。,1',
    '4,填空题,2 × 3 = ____。,,,,,6,,1',
  ].join('\r\n')

function column(s: string) {
  return s
    .trim()
    .replace(/[\s：:]/g, '')
    .replace(/^选项([a-h])$/i, '$1')
    .toUpperCase()
    .replace(/^(题目|问题|题目内容|试题|试题内容)$/, '题干')
    .replace(/^(正确|标准|参考)答案$/, '答案')
    .replace(/^(答案|题目|试题)解析$/, '解析')
    .replace(/^序号$/, '题号')
    .replace(/^(题目类型|类型)$/, '题型')
    .replace(/^分数$/, '分值')
}
export function fromTable(
  path: string,
  matrix: string[][],
  title?: string,
  answerFile = false,
): InputText {
  let at = matrix.findIndex((row) => row.some((v) => column(v) === (answerFile ? '题号' : '题干')))
  if (at === -1)
    return {
      path,
      title,
      text: '',
      issue: answerFile
        ? '答案表需要「题号」列，请勿省略题号。'
        : '找不到「题干」列，请按导入页的表格模板整理。',
    }
  if (answerFile) {
    // Also accept horizontal keys with one question per column.
    const first = matrix[at]
    if (column(first[0] || '') === '题号' && /^\d+$/.test(first[1]?.trim())) {
      const labels = matrix
        .slice(at)
        .filter((r) => ['题号', '答案', '解析'].includes(column(r[0] || '')))
      matrix = Array.from({ length: first.length }, (_, i) => labels.map((r) => r[i] || ''))
      at = 0
    }
    const names = matrix[at].map(column)
    if (!names.includes('答案') && !names.includes('解析'))
      return { path, title, text: '', issue: '请在题号旁增加「答案」或「解析」列。' }
    if (['题号', '答案', '解析'].some((label) => names.filter((n) => n === label).length > 1))
      return { path, title, text: '', issue: '表格中出现重复的题号、答案或解析列，请只保留一组。' }
  }
  const headers = matrix[at].map(column)
  const data: TableRow[] = []
  for (const row of matrix.slice(at + 1)) {
    if (!row.some((v) => v.trim())) continue
    const get = (name: string) => row[headers.indexOf(name)]?.trim() || ''
    const options = Array.from('ABCDEFGH', get)
    while (options.length && !options.at(-1)) options.pop()
    data.push({
      no: get('题号'),
      kind: get('题型'),
      stem: get('题干'),
      options,
      answer: get('答案'),
      explanation: get('解析'),
      points: get('分值'),
    })
  }
  if (!data.length) return { path, title, text: '', issue: '只读到表头，请在表头下方填写题目。' }
  return { path, title, rows: data, text: JSON.stringify(data) }
}
export async function csv(path: string, text: string, answerFile = false) {
  const { parse } = await import('csv-parse/browser/esm/sync')
  const headers = text.split(/\r?\n/).find((line) => /题干|题目|问题|试题|题号|序号/.test(line)) || ''
  const delimiter = headers.includes('\t')
    ? '\t'
    : headers.includes(';') && !headers.includes(',')
      ? ';'
      : ','
  try {
    return fromTable(
      path,
      parse(text, {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        delimiter,
        trim: true,
      }),
      undefined,
      answerFile,
    )
  } catch {
    throw Error('CSV 分隔符或引号不完整，请用表格软件重新导出 CSV。')
  }
}
