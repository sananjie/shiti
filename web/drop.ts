import { folderSources, selectionSources, type Folder, type Source } from './folders.ts'
import { supported } from './formats.ts'

type LocalFile = { name: string; kind: 'file'; getFile(): Promise<File> }
type DropItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<Folder | LocalFile | null>
}

const unavailable = '浏览器没有收到可读取的文件。若从微信拖入，请先下载或另存到电脑，再从文件夹拖入。'

function entryFile(entry: FileSystemFileEntry): LocalFile {
  return {
    name: entry.name,
    kind: 'file',
    getFile: () => new Promise<File>((resolve, reject) => entry.file(resolve, reject)),
  }
}

// Chromium returns directory entries in batches. Only an empty batch means the end.
function entryFolder(entry: FileSystemDirectoryEntry): Folder {
  return {
    name: entry.name,
    kind: 'directory',
    async *values() {
      const reader = entry.createReader()
      while (true) {
        const page = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        )
        if (!page.length) return
        for (const child of page) {
          if (child.isDirectory) yield entryFolder(child as FileSystemDirectoryEntry)
          else if (child.isFile) yield entryFile(child as FileSystemFileEntry)
        }
      }
    },
  }
}

async function capture(item: DropItem, fallback?: File): Promise<Source[]> {
  // Snapshot item references before the drop event ends and the data store becomes protected.
  let entry: FileSystemEntry | null = null
  try {
    entry = item.webkitGetAsEntry?.() ?? null
  } catch {
    /* try the standard file */
  }
  if (entry?.isDirectory) return folderSources(entryFolder(entry as FileSystemDirectoryEntry), true)
  let file = fallback
  try {
    file = item.getAsFile?.() ?? file
  } catch {
    /* use the file list or entry */
  }
  if (entry?.isFile && file) return selectionSources([file], false, true)
  let handle: Folder | LocalFile | null = null
  try {
    handle = entry?.isFile
      ? entryFile(entry as FileSystemFileEntry)
      : ((await item.getAsFileSystemHandle?.()) ?? null)
  } catch {
    /* use the file list */
  }
  if (handle?.kind === 'directory') return folderSources(handle, true)
  if (!file && handle?.kind === 'file') {
    try {
      file = await handle.getFile()
    } catch {
      return [{ path: handle.name, issue: unavailable }]
    }
  }
  if (!file) return [{ path: entry?.name || '拖入的文件', issue: unavailable }]
  if (
    !entry &&
    !handle &&
    !file.size &&
    !file.type &&
    !supported(file.name, true) &&
    !file.name.includes('.')
  )
    return [{ path: file.name, issue: '浏览器无法展开这个文件夹，请点击「选择文件夹」。' }]
  return selectionSources([file], false, true)
}

export async function droppedSources(transfer: DataTransfer): Promise<Source[]> {
  const items = Array.from(transfer.items || []).filter((item) => item.kind === 'file')
  const files = Array.from(transfer.files || [])
  if (!items.length && !files.length) throw Error(unavailable)
  if (!items.length) return selectionSources(files, false, true)
  const groups = await Promise.all(
    items.map((item, i) => capture(item, files.length === items.length ? files[i] : undefined)),
  )
  return groups.flat()
}
