import Dexie, { type ObservabilitySet } from 'dexie'
import { ref } from 'vue'
import { db, restore, snapshot } from './db.ts'
import { validateArchive } from './backup.ts'
import { workspace } from './workspace.ts'
import { storageError } from './storageError.ts'

// A separate, opt-in file store for browsers where native IndexedDB cannot open.
// Indexes are in memory. The committed manifest references immutable files by hash.
const folder = 'shiti-workspace-v1'
const manifest = 'library.json'
export const saveState = ref<'idle' | 'pending' | 'saved' | 'failed'>('idle')
export const saveError = ref('')
let directory: FileSystemDirectoryHandle
let revision = ''
let stored = new Set<string>()
let listening = false
let changes = 0
let saved = 0
let writing: Promise<void> | undefined

async function readManifest() {
  let handle: FileSystemFileHandle
  try {
    handle = await directory.getFileHandle(manifest)
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError') return
    throw e
  }
  const file = await handle.getFile()
  const state = JSON.parse(await file.text())
  if (!state || typeof state.revision !== 'string' || !state.revision)
    throw Error('备用题库索引无法读取，已停止写入。')
  return state
}
async function write(name: string, body: string | ArrayBuffer) {
  const handle = await directory.getFileHandle(name, { create: true })
  const stream = await handle.createWritable()
  try {
    await stream.write(body)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}
async function commit() {
  const previous = await readManifest()
  if ((previous?.revision || '') !== revision)
    throw Error('其他页面已更新备用题库。请导出本页备份，再重新打开，避免覆盖。')
  const state = await db.transaction('r', db.tables, async () => {
    const data = await snapshot()
    const materials = await db.materials.toArray()
    const ids = new Set(materials.filter((m) => m.name).map((m) => m.id))
    const added = await db.contents.bulkGet([...ids].filter((id) => !stored.has(id)))
    return { data, materials, ids, added }
  })
  for (const file of state.added) {
    if (!file || !/^[a-f0-9]{64}$/.test(file.id)) throw Error('资料原件缺失，请先导出备份。')
    await write(file.id, file.bytes)
  }
  // Publish the manifest last. Failed writes must leave the last readable index intact.
  const next = crypto.randomUUID()
  await write(
    manifest,
    JSON.stringify({ version: 1, revision: next, data: state.data, materials: state.materials }),
  )
  revision = next
  const old = stored
  stored = state.ids
  for (const id of old) if (!stored.has(id)) await directory.removeEntry(id).catch(() => {})
}
export function flushFiles() {
  if (workspace !== 'files' || saved === changes) return
  if (!writing) {
    saveState.value = 'pending'
    saveError.value = ''
    writing = (async () => {
      while (saved !== changes) {
        const target = changes
        await navigator.locks.request(folder, commit)
        saved = target
      }
      saveState.value = 'saved'
    })()
      .catch((e) => {
        saveState.value = 'failed'
        saveError.value = storageError(e).message
      })
      .finally(() => {
        writing = undefined
      })
  }
  return writing
}
function onWrite(parts: ObservabilitySet) {
  if (!Object.keys(parts).some((key) => key.startsWith('idb://' + db.name + '/'))) return
  changes++
  saveState.value = 'pending'
  // Leave Dexie's completed write transaction before taking a fresh snapshot.
  if (workspace === 'files') setTimeout(() => void flushFiles(), 0)
}
function protect(event: BeforeUnloadEvent) {
  if (saved === changes) return
  event.preventDefault()
  event.returnValue = true
}
export async function startWorkspace() {
  if (workspace === 'original' || listening) return
  if (workspace === 'files') {
    if (!navigator.storage?.getDirectory || !navigator.locks)
      throw Error('当前浏览器不支持备用题库所需的文件存储。可以先用临时练习。')
    const root = await navigator.storage.getDirectory()
    directory = await root.getDirectoryHandle(folder, { create: true })
    await navigator.locks.request(folder, async () => {
      const raw = await readManifest()
      if (raw) {
        const archive = await validateArchive(raw, async (id) => {
          const handle = await directory.getFileHandle(id)
          return (await handle.getFile()).arrayBuffer()
        })
        await restore(archive.data, archive.materials, archive.contents)
        revision = raw.revision
        stored = new Set(archive.contents.map((c) => c.id))
      } else {
        await commit()
      }
    })
    saveState.value = 'saved'
  }
  Dexie.on('storagemutated', onWrite)
  window.addEventListener('beforeunload', protect)
  listening = true
}
export function stopWorkspace() {
  if (!listening) return
  Dexie.on.storagemutated.unsubscribe(onWrite)
  window.removeEventListener('beforeunload', protect)
  listening = false
}
