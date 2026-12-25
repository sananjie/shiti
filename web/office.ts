import { unzipSync } from 'fflate'
import type { Figures, InputText } from './model.ts'
import { wordFigure } from './wordFigures.ts'
import { fromTable } from './table.ts'
import { extension } from './formats.ts'

function xml(bytes?: Uint8Array) {
  if (!bytes) throw Error('缺少文档正文，请在 Office 或 WPS 中检查并重新另存。')
  const content = new TextDecoder().decode(bytes)
  if (/<!DOCTYPE/i.test(content)) throw Error('不支持带外部声明的文档。')
  const doc = new DOMParser().parseFromString(content, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw Error('文档结构损坏，请重新另存。')
  return doc
}
type NodeWithChildren = Document | Element
const nodes = (el: NodeWithChildren, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag))
const attr = (el: Element | undefined, key: string) =>
  Array.from(el?.attributes || []).find((a) => a.localName === key)?.value || ''
const val = (el: Element, tag: string) => attr(nodes(el, tag)[0], 'val')
const textRuns = (el: Element) =>
  nodes(el, 't')
    .map((t) => t.textContent)
    .join('')

// Numbered lists are often stored in a separate XML part, without literal "1." or "A.".
function listPrefix(bytes?: Uint8Array) {
  const formats = new Map<string, { format: string; start: number }>()
  const counters = new Map<string, number>()
  if (bytes) {
    const root = xml(bytes)
    const lists = new Map(nodes(root, 'abstractNum').map((el) => [attr(el, 'abstractNumId'), el]))
    for (const list of nodes(root, 'num')) {
      const spec = lists.get(val(list, 'abstractNumId'))
      if (!spec) continue
      for (const level of nodes(spec, 'lvl')) {
        const index = attr(level, 'ilvl')
        const override = nodes(list, 'lvlOverride').find((el) => attr(el, 'ilvl') === index)
        const start = Number((override && val(override, 'startOverride')) || val(level, 'start') || 1)
        formats.set(attr(list, 'numId') + '/' + index, { format: val(level, 'numFmt'), start })
      }
    }
  }
  return (p: Element) => {
    const prop = nodes(p, 'numPr')[0]
    if (!prop) return ''
    const id = val(prop, 'numId'),
      level = Number(val(prop, 'ilvl') || 0)
    if (!id || id === '0') return ''
    const key = id + '/' + level
    const fmt = formats.get(key)
    const n = counters.get(key) ?? fmt?.start ?? 1
    counters.set(key, n + 1)
    for (let i = level + 1; i <= 8; i++) counters.delete(id + '/' + i)
    if (fmt?.format === 'decimal' || fmt?.format === 'decimalZero') return n + '. '
    if (fmt?.format === 'upperLetter' || fmt?.format === 'lowerLetter')
      return String.fromCharCode(64 + n) + '. '
    return ''
  }
}
function paragraphs(
  doc: NodeWithChildren,
  prefix?: (p: Element) => string,
  image?: (id: string) => string,
) {
  return nodes(doc, 'p')
    .map((p) => {
      let body = ''
      for (const el of nodes(p, '*')) {
        if (el.localName === 't') body += el.textContent
        if (image && el.localName === 'blip') body += image(attr(el, 'embed') || attr(el, 'link'))
        if (image && el.localName === 'imagedata') body += image(attr(el, 'id'))
        if (el.localName === 'tab') body += '\t'
        if (el.localName === 'br' || el.localName === 'cr') body += '\n'
      }
      return ((prefix?.(p) || '') + body).trim()
    })
    .filter(Boolean)
    .join('\n')
}
function word(path: string, parts: Record<string, Uint8Array>, answerFile: boolean): InputText {
  const doc = xml(parts['word/document.xml'])
  const figures: Figures = {}
  const rels = relationships(parts['word/_rels/document.xml.rels'], 'word')
  const tags = new Map<string, string>()
  let imageSize = 0
  let missing = 0
  function image(id: string) {
    if (!id) return ''
    const name = rels.get(id)
    if (name && parts[name] && name.startsWith('word/media/')) {
      const tag = tags.get(name)
      if (tag) return tag
      const figure = imageSize < 32 * 1024 * 1024 && wordFigure(name, parts[name])
      if (figure) {
        imageSize += figure.src.length
        const token = '〔图' + (tags.size + 1) + '〕'
        figures[token] = figure
        tags.set(name, token)
        return token
      }
    }
    missing++
    return '〔图片未读取〕'
  }
  const text = paragraphs(doc, listPrefix(parts['word/numbering.xml']), answerFile ? undefined : image)
  if (!text) throw Error('Word 中没读到文字。若为扫描件，请先做 OCR 文字识别。')
  const warnings: string[] = []
  if (tags.size) warnings.push('Word 题图会随题目保存。编辑时请保留〔图1〕等标记，公式请对照原件核对。')
  if (
    missing ||
    nodes(doc, 'oMath').length ||
    (!tags.size && (nodes(doc, 'drawing').length || nodes(doc, 'pict').length))
  )
    warnings.push('部分图片或公式无法按原样显示，建议将 Word 另存为 PDF 后按原图切题。')
  // Tables following the question bank template are common in teacher handouts.
  const tables = nodes(doc, 'tbl')
  if (tables.length === 1) {
    const matrix = nodes(tables[0], 'tr').map((tr) =>
      nodes(tr, 'tc').map((cell) => (tags.size ? paragraphs(cell, undefined, image) : textRuns(cell))),
    )
    if (answerFile && matrix.some((row) => row.some((v) => /^\s*(题号|序号)\s*$/.test(v)))) {
      return { ...fromTable(path, matrix, undefined, true), warnings }
    }
    if (
      !answerFile &&
      matrix[0]?.some((cell) => cell.trim() === '题干') &&
      !nodes(doc, 'p').some((p) => !tables[0].contains(p) && /^\s*\d+[.、．]/.test(textRuns(p)))
    ) {
      return { ...fromTable(path, matrix), warnings, figures: tags.size ? figures : undefined }
    }
  }
  return { path, text, warnings, figures: tags.size ? figures : undefined }
}
function relationships(bytes: Uint8Array | undefined, root: string) {
  const rels = new Map<string, string>()
  if (bytes) {
    for (const rel of nodes(xml(bytes), 'Relationship')) {
      if (attr(rel, 'TargetMode') === 'External') continue
      const raw = attr(rel, 'Target')
      const name = raw.startsWith('/') ? raw.slice(1) : root + '/' + raw.replace(/^\.\//, '')
      rels.set(attr(rel, 'Id'), name)
    }
  }
  return rels
}
function slides(path: string, parts: Record<string, Uint8Array>): InputText {
  let files = Object.keys(parts)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const rels = relationships(parts['ppt/_rels/presentation.xml.rels'], 'ppt')
  if (parts['ppt/presentation.xml'] && rels.size) {
    const ordered = nodes(xml(parts['ppt/presentation.xml']), 'sldId').map((el) => {
      // Each slide has both a numeric id and a namespaced relationship id.
      const ref = Array.from(el.attributes).find((a) => a.localName === 'id' && a.prefix)
      return rels.get(ref?.value || '')
    })
    if (ordered.length && ordered.every((name): name is string => !!name && files.includes(name)))
      files = ordered
  }
  const empty: number[] = []
  const chunks = files.map((file, i) => {
    const text = paragraphs(xml(parts[file]))
    if (!text) empty.push(i + 1)
    return text
  })
  if (!chunks.some(Boolean)) throw Error('幻灯片中没有可提取的文字。图片中的题目需要先做 OCR 文字识别。')
  const warnings = ['按幻灯片文本框顺序提取，请核对图表和题目顺序。']
  if (empty.length) warnings.push('未读到文字的幻灯片为第 ' + empty.join('、') + ' 页。')
  return { path, text: chunks.join('\n'), warnings }
}
function workbook(path: string, parts: Record<string, Uint8Array>, answerFile: boolean): InputText[] {
  const strings = parts['xl/sharedStrings.xml']
    ? nodes(xml(parts['xl/sharedStrings.xml']), 'si').map(textRuns)
    : []
  const rels = relationships(parts['xl/_rels/workbook.xml.rels'], 'xl')
  const sheets = nodes(xml(parts['xl/workbook.xml']), 'sheet').filter(
    (s) => !['hidden', 'veryHidden'].includes(attr(s, 'state')),
  )
  if (!sheets.length) throw Error('没有可见的工作表。')
  return sheets.map((sheet, i) => {
    const name = attr(sheet, 'name') || '工作表' + (i + 1)
    const base = path
      .split('/')
      .at(-1)!
      .replace(/\.xlsx$/i, '')
    const title = sheets.length > 1 ? base + ' · ' + name : base
    try {
      const file = rels.get(attr(sheet, 'id')) || 'xl/worksheets/sheet' + (i + 1) + '.xml'
      const matrix = nodes(xml(parts[file]), 'row').map((row) => {
        const values: string[] = []
        for (const cell of nodes(row, 'c')) {
          const letters = attr(cell, 'r').match(/^[A-Z]+/)?.[0]
          const col = letters
            ? Array.from(letters).reduce((n, l) => 26 * n + l.charCodeAt(0) - 64, 0) - 1
            : values.length
          if (col < 0 || col >= 16384) continue
          const type = attr(cell, 't')
          const raw = nodes(cell, 'v')[0]?.textContent ?? ''
          values[col] =
            type === 's' ? strings[Number(raw)] || '' : type === 'inlineStr' ? textRuns(cell) : raw
        }
        return values
      })
      return fromTable(path, matrix, title, answerFile)
    } catch {
      return {
        path,
        title,
        text: '',
        issue: '工作表「' + name + '」读取失败，请单独另存为 CSV 后再试。',
      }
    }
  })
}
export function office(path: string, bytes: Uint8Array, answerFile = false): InputText[] {
  const kind = extension(path)
  const wanted =
    kind === 'docx'
      ? /^word\/(?:(?:document|numbering)\.xml|_rels\/document\.xml\.rels|media\/[^/]+\.(?:png|jpe?g|gif|webp|wmf))$/i
      : kind === 'xlsx'
        ? /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/
        : /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/
  let total = 0
  let parts
  try {
    parts = unzipSync(bytes, {
      filter(entry) {
        if (!wanted.test(entry.name) || (answerFile && entry.name.startsWith('word/media/')))
          return false
        total += entry.originalSize
        if (total > 32 * 1024 * 1024) throw RangeError()
        return true
      },
    })
  } catch (e) {
    if (e instanceof RangeError) throw Error('解压后的文档内容过大，请分卷导入。')
    throw Error('文件损坏、已加密或格式不符，请另存为无密码的 Office 文件。')
  }
  if (kind === 'xlsx') return workbook(path, parts, answerFile)
  return [kind === 'docx' ? word(path, parts, answerFile) : slides(path, parts)]
}
