import { type Layer, subset, meaningful, type Study } from './study.ts'
import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate'
import { db, snapshot, checkBackup, prepareScans, type Snapshot } from './db.ts'
import { fingerprint, asFile, type Binary } from './materials.ts'
import type { Material, Scan, InputText } from './model.ts'

export interface Backup {
  data: Snapshot
  materials: Material[]
  contents: Binary[]
}
export async function fullBackup() {
  const files: Record<string, Uint8Array> = {}
  await db.transaction('r', db.tables, async () => {
    const materials = await db.materials.toArray()
    files['database.json'] = strToU8(JSON.stringify({ version: 1, materials, data: await snapshot() }))
    for (const item of materials) {
      if (!item.name) continue
      const binary = await db.contents.get(item.id)
      if (!binary) throw Error('缺少原件 ' + item.name)
      files['files/' + item.id] = new Uint8Array(binary.bytes)
    }
  })
  // Store binary material as-is. PDFs, media and Office files are usually already compressed.
  return new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
export async function readBackup(file: File): Promise<Backup> {
  if (/\.json$/i.test(file.name))
    return { data: checkBackup(await file.text()), materials: [], contents: [] }
  return unpack(file, 'database.json')
}

// Drafts go through import preview and duplicate checks, never the replace-all restore path.
export async function draftFile(scans: Scan[]) {
  const { papers, questions, attachments } = await prepareScans(scans)
  const files: Record<string, Uint8Array> = {}
  const materials = new Map<string, Material>()
  for (const { material, content } of attachments) {
    files['files/' + content.id] = new Uint8Array(content.bytes)
    materials.set(material.id, material)
  }
  const checks = scans.filter((s) => !s.skipped).map((s) => ({ risk: s.risk, warnings: s.warnings }))
  files['draft.json'] = strToU8(
    JSON.stringify({
      version: 1,
      materials: [...materials.values()],
      checks,
      data: { format: 'shiti-1', papers, questions, attempts: [], paused: [] },
    }),
  )
  return new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], {
    type: 'application/octet-stream',
  })
}
export async function readDraft(file: File): Promise<InputText[]> {
  const { data, materials, contents, checks } = await unpack(file, 'draft.json')
  const binaries = new Map(contents.map((c) => [c.id, c.bytes]))
  const originals = new Map(materials.map((m) => [m.id, asFile(m, binaries.get(m.id)!)]))
  return data.papers.map(({ originals: ids, ...paper }, i) => {
    const questions = data.questions.filter((q) => q.paperId === paper.id)
    if (!questions.length) throw Error()
    const prepared: Scan = {
      paper,
      questions,
      files: ids?.map((id) => originals.get(id)!),
      notices: [],
      failed: paper.pending?.length || 0,
      skipped: '',
      risk: checks[i].risk,
      warnings: checks[i].warnings,
    }
    return { path: file.name, text: '', subject: paper.subject, prepared }
  })
}
async function unpack(file: File, manifest: 'database.json' | 'draft.json' | 'study.json') {
  const input = new Uint8Array(await file.arrayBuffer())
  const files = unzipSync(input, {
    filter: (entry) =>
      entry.compression === 0 && (entry.name === manifest || /^files\/[a-f0-9]{64}$/.test(entry.name)),
  })
  const raw = JSON.parse(strFromU8(files[manifest]))
  const { data, materials, contents } = await validateArchive(
    raw,
    async (id) => files['files/' + id]?.slice().buffer,
  )
  const checks: { risk?: string[]; warnings?: string[] }[] = raw.checks || []
  if (
    manifest === 'draft.json' &&
    (!Array.isArray(checks) ||
      checks.length !== data.papers.length ||
      checks.some(
        (c) =>
          !c ||
          [c.risk, c.warnings].some(
            (a) => a !== undefined && (!Array.isArray(a) || a.some((x) => typeof x !== 'string')),
          ),
      ))
  )
    throw Error()
  return { data, materials, contents, checks }
}

export async function validateArchive(
  raw: { version: number; materials: Material[]; data: Snapshot },
  getBinary: (id: string) => Promise<ArrayBuffer | undefined>,
): Promise<Backup> {
  if (raw.version !== 1 || !Array.isArray(raw.materials)) throw Error()
  const ids = new Set<string>()
  const contents: Binary[] = []
  for (const m of raw.materials as Material[]) {
    if (
      !m ||
      ![m.id, m.name, m.subject, m.category, m.tags, m.title].every((s) => typeof s === 'string') ||
      !m.id ||
      ids.has(m.id) ||
      !Number.isFinite(m.added) ||
      !Number.isSafeInteger(m.size) ||
      m.size < 0
    )
      throw Error()
    if (
      (m.link !== undefined && m.link !== '' && !/^https?:\/\//i.test(m.link)) ||
      (m.body !== undefined && typeof m.body !== 'string') ||
      (m.page !== undefined && (!Number.isSafeInteger(m.page) || m.page < 1))
    )
      throw Error()
    if (
      m.notes !== undefined &&
      (!m.notes ||
        typeof m.notes !== 'object' ||
        Array.isArray(m.notes) ||
        Object.values(m.notes).some((x) => typeof x !== 'string'))
    )
      throw Error()
    if (
      m.highlights !== undefined &&
      (!Array.isArray(m.highlights) ||
        m.highlights.some((r) => !r || ![r.x, r.y, r.h, r.w, r.page].every(Number.isFinite)))
    )
      throw Error()
    if (m.name) {
      if (!/^[a-f0-9]{64}$/.test(m.id)) throw Error()
      const bytes = await getBinary(m.id)
      if (!bytes || bytes.byteLength !== m.size || (await fingerprint(bytes)) !== m.id) throw Error()
      contents.push({ id: m.id, bytes })
    }
    ids.add(m.id)
  }
  const data = checkBackup(JSON.stringify(raw.data), new Set(contents.map((c) => c.id)))
  return { data, materials: raw.materials, contents }
}

// Exchange a single run. Never export other runs, grading history, private memos or material notes.
export async function exportStudy(id: string, keep: readonly Layer[], includeSources: boolean) {
  const files: Record<string, Uint8Array> = {}
  await db.transaction('r', db.tables, async () => {
    const study = await db.studies.get(id)
    if (!study) throw Error('找不到这份存档')
    const traces = (await db.traces.where('run').equals(id).toArray())
      .map((t) => subset(t, keep))
      .filter(meaningful)
    if (!traces.length) throw Error('所选内容为空')
    const selected = await db.questions.bulkGet(study.ids)
    const pids = [...new Set(selected.map((q) => q!.paperId))]
    const data: Snapshot = {
      format: 'shiti-1',
      session: undefined,
      paused: [],
      studies: [study],
      traces,
      attempts: [],
      papers: [],
      questions: [],
    }
    const sources = new Set<string>()
    for (const pid of pids) {
      const p = await db.papers.get(pid)
      if (!p) throw Error('试卷不存在')
      const qs = await db.questions.where('paperId').equals(pid).toArray()
      const originals = [...new Set(qs.filter((q) => q.regions?.length).map((q) => q.originalId!))]
      for (const mid of originals) sources.add(mid)
      data.papers.push({
        id: pid,
        title: p.title,
        subject: p.subject,
        file: p.file,
        added: p.added,
        originals,
      })
      for (const q of qs) {
        const { memo, raw, score, inMistakes, ...base } = q
        data.questions.push({ ...base, history: '未知', unsure: false, favorite: false })
      }
    }
    const materials: Material[] = []
    for (const mid of sources) {
      if (!includeSources) throw Error('切题卷必须附带原件，请勾选包含原件后导出。')
      const m = await db.materials.get(mid)
      const binary = await db.contents.get(mid)
      if (!m || !binary) throw Error('原件缺失')
      const { id, title, subject, name, size, category, added } = m
      materials.push({ id, title, subject, name, size, category, added, tags: '' })
      files['files/' + mid] = new Uint8Array(binary.bytes)
    }
    files['study.json'] = strToU8(JSON.stringify({ version: 1, materials, data }))
  })
  return new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], {
    type: 'application/octet-stream',
  })
}

export async function importStudy(file: File): Promise<Study> {
  const { data, materials, contents } = await unpack(file, 'study.json')
  const source = data.studies[0]
  if (data.studies.length !== 1 || !data.traces.length || data.traces.some((t) => t.run !== source.id))
    throw Error('存档结构无效')
  const id = crypto.randomUUID()
  const study: Study = {
    id,
    title: source.title,
    ids: source.ids,
    updated: source.updated,
    mode: source.mode,
    origin: '导入',
  }
  const usedPapers = new Set(
    data.questions.filter((q) => study.ids.includes(q.id)).map((q) => q.paperId),
  )
  const needed = new Set(data.questions.flatMap((q) => (q.regions?.length ? [q.originalId!] : [])))
  const shape = (q: Snapshot['questions'][number]) =>
    JSON.stringify([
      q.paperId,
      q.no,
      q.kind,
      q.stem,
      q.options,
      q.figures,
      q.originalId,
      q.regions?.map((r) => [r.page, r.x, r.y, r.w, r.h]),
    ])
  await db.transaction('rw', db.tables, async () => {
    for (const p of data.papers) {
      if (!usedPapers.has(p.id)) throw Error('存档含无关试卷')
      const qs = data.questions.filter((q) => q.paperId === p.id)
      if (await db.papers.get(p.id)) {
        const local = await db.questions.bulkGet(qs.map((q) => q.id))
        if (qs.some((q, i) => study.ids.includes(q.id) && (!local[i] || shape(local[i]!) !== shape(q))))
          throw Error('同名编号的题面或切题位置有变化，未覆盖本地试卷。')
        continue
      }
      await db.papers.add({
        id: p.id,
        subject: p.subject,
        title: p.title,
        file: p.file,
        added: Date.now(),
        originals: p.originals?.filter((mid) => needed.has(mid)),
      })
      await db.questions.bulkAdd(
        qs.map((q) => ({
          ...q,
          favorite: false,
          unsure: false,
          memo: '',
          history: '未知' as const,
          inMistakes: false,
          raw: undefined,
          score: undefined,
        })),
      )
    }
    for (const m of materials) {
      if (!needed.has(m.id) || !m.name) throw Error('原件不匹配')
      if (await db.materials.get(m.id)) continue
      const { id, title, subject, name, size, category, added } = m
      await db.materials.add({ id, title, subject, name, size, category, added, tags: '' })
      await db.contents.add(contents.find((c) => c.id === id)!)
    }
    await db.studies.add(study)
    await db.traces.bulkAdd(data.traces.map((t) => ({ ...t, run: id })))
  })
  return study
}
