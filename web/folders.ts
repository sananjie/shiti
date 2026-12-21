import { readTxt } from './parse.ts'
import { readerIssue } from './readerStatus.ts'
import { csv } from './table.ts'
import { extension, isPicture, legacyHint, maxFileSize, supported } from './formats.ts'
import type { InputText } from './model.ts'

export interface Folder {
  name: string
  kind: 'directory'
  values(): AsyncIterable<Folder | { kind: 'file'; name: string; getFile(): Promise<File> }>
}
export type PickFolder = () => Promise<Folder>
export interface Source {
  path: string
  text?: string
  open?: () => Promise<File>
  issue?: string
}
type Progress = (message: string) => void

type Recognizer = (
  file: File,
  progress: Progress,
) => Promise<{ text: string; empty: string[]; recognition?: InputText['recognition'] }>

async function extract(
  source: Source,
  progress: Progress,
  recognize?: Recognizer,
  screenshotPdf = false,
): Promise<InputText[]> {
  const { path } = source
  if (source.issue) return [{ path, text: '', issue: source.issue }]
  // Older versions of the localhost shortcut return the TXT content directly.
  if (source.text !== undefined) return [{ path, text: source.text }]
  const file = await source.open!()
  // A phone screenshot PDF may contain just a page number in its text layer.
  const asImage = isPicture(path) || (screenshotPdf && extension(path) === 'pdf')
  const docs = recognize && asImage ? [] : await readDocument(file, path, progress)
  if (!recognize || (docs.length && docs[0].ocr !== 'needed'))
    return recognize ? docs.map((doc) => ({ ...doc, files: [file] })) : docs
  if (file.size > maxFileSize) throw Error('文件超过 40 MB，请拆分后再导入。')
  const { text, empty, recognition } = await recognize(file, progress)
  const warnings = ['通过 OCR 识别，请对照原图核对遗漏、字母和数字。']
  if (empty.length) warnings.push('以下页面未读到文字：' + empty.join('、'))
  return [{ path, text, warnings, recognition, files: [file], ocr: 'recognized' }]
}

export async function readDocument(
  f: File,
  path: string,
  progress: Progress,
  answerFile = false,
): Promise<InputText[]> {
  if (!supported(path)) throw Error('请选择支持的文档格式。' + legacyHint)
  if (f.size > maxFileSize) throw Error('文件超过 40 MB，请拆分后再导入。')
  const kind = extension(path)
  if (kind === 'txt' || kind === 'md') return [{ path, text: await readTxt(f) }]
  if (kind === 'csv') return [await csv(path, await readTxt(f), answerFile)]
  const bytes = new Uint8Array(await f.arrayBuffer())
  if (kind === 'pdf') return [await (await import('./pdf.ts')).pdf(path, bytes, progress)]
  return (await import('./office.ts')).office(path, bytes, answerFile)
}

export async function readSources(
  sources: Source[],
  progress: Progress = () => {},
  recognize?: Recognizer,
  screenshotPdf = false,
) {
  const result: InputText[] = []
  for (const [i, source] of sources.entries()) {
    const prefix = i + 1 + ' / ' + sources.length + '　' + source.path.split('/').at(-1)
    progress(prefix)
    try {
      result.push(
        ...(await extract(
          source,
          (detail) => progress(prefix + ' · ' + detail),
          recognize,
          screenshotPdf,
        )),
      )
    } catch (e) {
      result.push({
        path: source.path,
        text: '',
        issue:
          readerIssue(e) ??
          (e instanceof Error && e.name === 'Error'
            ? e.message
            : '无法读取文件，请检查权限或文件是否损坏。'),
      })
    }
  }
  return result
}
async function collect(dir: Folder, sources: Source[], withImages: boolean, parent = '') {
  const prefix = parent + dir.name + '/'
  try {
    for await (const item of dir.values()) {
      if (item.kind === 'directory') {
        if (!item.name.startsWith('.')) await collect(item, sources, withImages, prefix)
      } else if (supported(item.name, withImages)) {
        sources.push({ path: prefix + item.name, open: () => item.getFile() })
      }
    }
  } catch {
    sources.push({ path: prefix.slice(0, -1), issue: '无法读取这个文件夹，请检查访问权限。' })
  }
}
export async function folderSources(dir: Folder, withImages = false) {
  const sources: Source[] = []
  await collect(dir, sources, withImages)
  return sources
}
export async function readFolder(dir: Folder, progress?: Progress) {
  return readSources(await folderSources(dir), progress)
}
export function selectionSources(files: File[], directory = false, withImages = false) {
  const sources: Source[] = []
  for (const file of files) {
    const path = file.webkitRelativePath || file.name
    if (supported(path, withImages) || (withImages && extension(path) === 'shiti'))
      sources.push({ path, open: async () => file })
    else if (!directory && !file.webkitRelativePath && !file.name.startsWith('~$')) {
      const old = ['doc', 'xls', 'ppt'].includes(extension(path))
      sources.push({ path, issue: old ? legacyHint : '暂不支持这种格式，请转换成文字文档或表格。' })
    }
  }
  return sources
}
export function readSelection(files: File[], progress?: Progress, directory = false) {
  return readSources(selectionSources(files, directory), progress)
}
export function groupLocal(items: Source[]) {
  const groups = new Map<string, Source[]>()
  for (const item of items) {
    const path = item.path.replaceAll('\\', '/')
    if (!supported(path)) continue
    const parent = path.split('/').slice(0, -1).join('/') || '计算复习资料（根目录）'
    const entries = groups.get(parent) ?? []
    entries.push(item)
    groups.set(parent, entries)
  }
  return Array.from(groups, ([name, files]) => ({ name, files })).sort((a, b) =>
    a.name.localeCompare(b.name, 'zh'),
  )
}
