import {
  type Study,
  type Trace,
  type Layer,
  subset,
  meaningful,
  validateStudies,
  stamp,
} from './study.ts'
import { attach, type Attachment, type Binary } from './materials.ts'
import type { Material } from './model.ts'
import { workspace } from './workspace.ts'
import { IDBFactory as MemoryFactory, IDBKeyRange as MemoryRange } from 'fake-indexeddb'
import Dexie, { type Table } from 'dexie'
import { autoCollect } from './mistakes.ts'
import type { Question, Paper, Attempt, Session, Scan, Proposal } from './model.ts'
import { grade, isFigure, normalize, types, written, type Figures } from './model.ts'
import { currentNote, correct, type Correction } from './review.ts'

// Dexie immediately retries UnknownError several times. Only suppress repeats
// of a confirmed backing-store failure inside a single explicit open attempt.
// Do not replace window.indexedDB or interfere with other apps or upgrades.
let attempt: { failed?: DOMException } | undefined
function nativeOptions() {
  const factory = Dexie.dependencies.indexedDB
  if (!factory) return {}
  const open: IDBFactory['open'] = (...args) => {
    const current = attempt
    if (current?.failed) throw current.failed
    const record = (error: DOMException | null) => {
      if (current && error?.name === 'UnknownError' && /opening backing store/i.test(error.message))
        current.failed = error
    }
    try {
      const request = factory.open(...args)
      if (current) request.addEventListener('error', () => record(request.error))
      return request
    } catch (error) {
      record(error as DOMException)
      throw error
    }
  }
  return {
    indexedDB: new Proxy(factory, {
      get(target, key) {
        if (key === 'open') return open
        const value = Reflect.get(target, key, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    }),
  }
}
const original = workspace === 'original'
export const db = new Dexie(
  original ? 'shiti-local' : 'shiti-' + workspace + '-' + crypto.randomUUID(),
  original ? nativeOptions() : { indexedDB: new MemoryFactory(), IDBKeyRange: MemoryRange },
) as Dexie & {
  studies: Table<Study, string>
  traces: Table<Trace, [string, string]>
  materials: Table<Material, string>
  contents: Table<Binary, string>
  papers: Table<Paper, string>
  questions: Table<Question, string>
  attempts: Table<Attempt, string>
  sessions: Table<Session, string>
}
db.version(1).stores({
  papers: 'id,subject',
  questions: 'id,paperId',
  attempts: 'id,qid,time',
  sessions: 'key',
})

// Remove stale scan flags from previously edited questions, preserving raw text and other warnings.
db.version(2)
  .stores({})
  .upgrade(async (tx) => {
    await tx
      .table<Question, string>('questions')
      .toCollection()
      .modify((q) => {
        const note = currentNote(q)
        if (note !== q.note) q.note = note
      })
  })

db.version(3).stores({ materials: 'id,subject,added', contents: 'id' })

db.version(4)
  .stores({ studies: 'id,updated', traces: '[run+qid],run,qid' })
  .upgrade(async (tx) => {
    await migrateSessions(await tx.table('sessions').toArray())
  })
async function migrateSessions(rows: Session[]) {
  for (const s of rows) {
    const attempts = await db.attempts.bulkGet(s.ids.map((_, i) => s.run + ':' + i))
    for (const [i, qid] of s.ids.entries()) {
      const a = attempts[i]
      const row = {
        run: s.run,
        qid,
        text: s.scratch?.[i],
        given: a?.given ?? s.drafts?.[i],
        result: a?.result,
        key: a?.key,
      }
      if (meaningful(row)) await changeTrace(s, qid, row, s.updated || a?.time || Date.now())
    }
  }
}
// After an unsuccessful auto-open, Dexie can keep returning the first error.
// Retry only the connection, never replay a write transaction.
let opening: Promise<void> | undefined
export function connect() {
  if (db.isOpen()) return
  if (!opening) {
    attempt = {}
    opening = Promise.resolve(db.open())
      .then(() => undefined)
      .finally(() => {
        attempt = undefined
        opening = undefined
      })
  }
  return opening
}

export async function snapshot() {
  if (!db.isOpen()) await connect()
  return db.transaction(
    'r',
    [db.sessions, db.papers, db.questions, db.attempts, db.studies, db.traces],
    async () => {
      const [session, ...paused] = (await db.sessions.toArray()).sort(
        (a, b) => (b.updated || 0) - (a.updated || 0),
      )
      return {
        format: 'shiti-1',
        studies: await db.studies.orderBy('updated').reverse().toArray(),
        traces: await db.traces.toArray(),
        papers: await db.papers.toArray(),
        questions: await db.questions.toArray(),
        attempts: await db.attempts.orderBy('time').toArray(),
        session: session as Session | undefined,
        paused,
      }
    },
  )
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>
// Old installations have one row keyed "current". Keep that row intact;
// every new run uses its own UUID in the very same object store.
export async function remember(s: Session, fresh = false) {
  return db.transaction('rw', [db.sessions, db.questions, db.papers], async () => {
    const existing = await db.sessions.get(s.key)
    if (!fresh && (!existing || existing.run !== s.run)) throw Error('这轮练习已结束，请刷新页面')
    const all = await db.sessions.toArray()
    const updated = all.reduce((t, v) => Math.max(t, (v.updated || 0) + 1), Date.now())
    // Only move the bookmark. Another transaction may already have saved newer answers.
    const next = { ...(!fresh && existing ? existing : s), index: s.index, updated }
    if (next.remainingMs !== undefined) {
      if (s.remainingMs === undefined) throw Error('考试已暂停，请从练习记录继续')
      if (next.remainingMs > 0) next.deadline = Date.now() + next.remainingMs
      delete next.remainingMs
    }
    if (fresh) {
      if ((await db.questions.bulkGet(s.ids)).some((q) => !q)) throw Error('题库已更新，请重选试卷')
      await db.sessions.add(next)
    } else await db.sessions.put(next)
    const ids = fresh ? next.ids : [next.ids[next.index]]
    const papers = new Set((await db.questions.bulkGet(ids)).map((q) => q!.paperId))
    for (const id of papers)
      await db.papers.update(
        id,
        next.mode === '浏览' ? { lastRead: updated } : { lastPractice: updated },
      )
    return next
  })
}
// Session keys from older backups can be reused. End only the runs shown in the confirmation.
export function endSessions(sessions: Session[]) {
  return db.transaction('rw', db.sessions, async () => {
    const keys = sessions.map((s) => s.key)
    const rows = await db.sessions.bulkGet(keys)
    if (rows.some((row, i) => row?.run !== sessions[i].run))
      throw Error('练习记录已更新，请重新打开后选择。')
    await db.sessions.bulkDelete(keys)
  })
}
// Use the persisted draft, including writes queued just before the user left.
export function leaveExam(s: Session, pause: boolean) {
  return db.transaction('rw', db.sessions, async () => {
    const sheet = await db.sessions.get(s.key)
    if (!sheet?.immersive || sheet.run !== s.run || sheet.submitted || sheet.remainingMs !== undefined)
      throw Error('考试状态已变化，请刷新后查看练习记录。')
    const now = Date.now()
    if (sheet.deadline && sheet.deadline <= now) throw Error('考试已到时，请交卷。')
    if (!pause) return db.sessions.delete(sheet.key)
    sheet.remainingMs = sheet.deadline ? sheet.deadline - now : 0
    delete sheet.deadline
    sheet.updated = now
    await db.sessions.put(sheet)
  })
}
// Write large file data only once, even if several sheets reference the same file.
export async function archive(entries: Attachment[]) {
  return db.transaction('rw', [db.materials, db.contents], async () => {
    let added = 0
    for (const { material, content } of entries) {
      const old = await db.materials.get(material.id)
      if (old) {
        if (old.trashed) await db.materials.update(old.id, { trashed: undefined })
        continue
      }
      await db.materials.add(material)
      await db.contents.add(content)
      added++
    }
    return added
  })
}
export async function prepareScans(scans: Scan[]) {
  const valid = scans.filter((s) => !s.skipped)
  const seen = new Map<File, Attachment>()
  const papers: Paper[] = []
  for (const s of valid) {
    const originals: string[] = []
    for (const file of s.files || []) {
      let entry = seen.get(file)
      if (!entry) {
        entry = await attach(file, s.paper.subject)
        seen.set(file, entry)
      }
      originals.push(entry.material.id)
    }
    papers.push(originals.length ? { ...s.paper, originals } : s.paper)
  }
  return { papers, questions: valid.flatMap((s) => s.questions), attachments: [...seen.values()] }
}
export async function saveScans(scans: Scan[]) {
  await connect()
  const { papers, questions, attachments } = await prepareScans(scans)
  await db.transaction('rw', [db.papers, db.questions, db.materials, db.contents], async () => {
    if (attachments.length) await archive(attachments)
    await db.papers.bulkAdd(papers)
    await db.questions.bulkAdd(questions)
  })
}
export function attemptId(s: Session) {
  return s.run + ':' + s.index
}
// A retry of the same submission must never create a second record.
// Starting a new practice run creates a new key even for the same question.
async function updateMistake(q: Question, result: boolean | null, auto: boolean) {
  if (result === null) return
  let keep = q.inMistakes
  if (!auto && !result && keep === undefined) {
    // Earlier databases derived membership from the most recent attempt.
    const history = await db.attempts.where('qid').equals(q.id).sortBy('time')
    keep = history.at(-1)?.result === false
  }
  await db.questions.update(q.id, { inMistakes: !result && (auto || !!keep) })
}
export async function submit(s: Session, raw: string) {
  const auto = autoCollect.value
  return db.transaction(
    'rw',
    [db.questions, db.attempts, db.sessions, db.studies, db.traces],
    async () => {
      const id = attemptId(s)
      const current = await db.sessions.get(s.key)
      if (
        !current ||
        id !== attemptId(current) ||
        current.immersive ||
        s.immersive ||
        s.mode !== '练习' ||
        current.mode !== '练习' ||
        current.ids[current.index] !== s.ids[s.index]
      )
        throw Error('练习已在其他页面切换，请刷新')
      const exists = await db.attempts.get(id)
      if (exists) return exists
      const q = await db.questions.get(s.ids[s.index])
      const given = q && normalize(q, raw)
      if (!q || !given) throw Error('请选择或填写有效答案')
      const row: Attempt = {
        id,
        qid: q.id,
        given,
        key: q.answer,
        result: grade(q, given),
        time: Date.now(),
      }
      await updateMistake(q, row.result, auto)
      await changeTrace(current, q.id, { given, key: row.key, result: row.result })
      await db.attempts.add(row)
      return row
    },
  )
}
// Input events start transactions in order. Use the latest stored sheet so changing
// position, resuming, and late callbacks cannot overwrite a different question.
export async function saveDraft(s: Session, value: string) {
  return db.transaction('rw', [db.sessions, db.studies, db.traces], async () => {
    const sheet = await db.sessions.get(s.key)
    if (
      !sheet ||
      sheet.mode !== '练习' ||
      sheet.run !== s.run ||
      sheet.submitted ||
      sheet.remainingMs !== undefined ||
      (sheet.immersive && !sheet.drafts) ||
      sheet.ids[s.index] !== s.ids[s.index] ||
      value.length > 2000
    )
      throw Error('无法写入答题卡，请重新打开本轮练习')
    if (sheet.drafts) sheet.drafts[s.index] = value
    else (sheet.selections ??= sheet.ids.map(() => ''))[s.index] = value
    await changeTrace(sheet, s.ids[s.index], { given: value })
    await db.sessions.put(sheet)
    return sheet
  })
}
export async function submitSheet(s: Session, expected: string[]) {
  const auto = autoCollect.value
  return db.transaction(
    'rw',
    [db.sessions, db.questions, db.attempts, db.studies, db.traces],
    async () => {
      const sheet = await db.sessions.get(s.key)
      if (!sheet?.immersive || sheet.run !== s.run || sheet.remainingMs !== undefined)
        throw Error('考试已暂停或结束，请查看练习记录')
      if (sheet.submitted) return sheet
      if (!sheet.drafts || JSON.stringify(sheet.drafts) !== JSON.stringify(expected))
        throw Error('答题卡已变化，请返回题库后重新打开检查。')
      const qs = await db.questions.bulkGet(sheet.ids)
      const time = Date.now()
      const rows: Attempt[] = []
      for (const [i, q] of qs.entries()) {
        if (!q) throw Error('题库已变化，请检查试卷')
        const raw = sheet.drafts[i]
        if (!raw.trim()) continue
        const given = normalize(q, raw)
        if (!given) throw Error('请检查第 ' + (i + 1) + ' 题的作答。')
        const result = grade(q, given)
        await updateMistake(q, result, auto)
        await changeTrace(sheet, q.id, { given, result, key: q.answer }, time)
        rows.push({
          id: sheet.run + ':' + i,
          qid: q.id,
          given,
          key: q.answer,
          result,
          time,
        })
      }
      if (rows.length) await db.attempts.bulkAdd(rows)
      sheet.submitted = time
      delete sheet.drafts
      await db.sessions.put(sheet)
      return sheet
    },
  )
}
export async function accept(rows: Proposal[], ai: boolean) {
  await db.transaction('rw', db.questions, async () => {
    for (const r of rows.filter((r) => r.selected)) {
      const q = await db.questions.get(r.q.id)
      if (
        !q ||
        q.stem !== r.q.stem ||
        q.kind !== r.q.kind ||
        JSON.stringify(q.options) !== JSON.stringify(r.q.options)
      )
        throw Error('题目已变化，请刷新并重新核对')
      const explanationSource = ai ? 'AI 已核对' : '手动'
      if (r.explainOnly) {
        if (!q.answer || q.answer !== r.answer || q.explanation || !r.explanation.trim())
          throw Error('答案或解析已变化，请刷新并重新核对')
        await db.questions.update(q.id, { explanation: r.explanation.trim(), explanationSource })
        continue
      }
      if (q.answer || !normalize(q, r.answer)) throw Error('题目已变化，请刷新并重新核对')
      await db.questions.update(q.id, {
        answer: r.answer,
        source: ai ? '已核对' : '手动',
        ...(!q.explanation && r.explanation ? { explanation: r.explanation, explanationSource } : {}),
      })
    }
  })
}
// Changes to personal study records can coexist with edits to the question.
function questionContent({ favorite, unsure, inMistakes, memo, ...content }: Question) {
  return JSON.stringify(content)
}
export async function saveCorrection(edit: Correction) {
  await db.transaction('rw', [db.papers, db.questions], async () => {
    const p = await db.papers.get(edit.question.paperId)
    if (!p) throw Error('试卷已移除')
    const qs = await db.questions.where('paperId').equals(p.id).toArray()
    const current = qs.find((q) => q.id === edit.original?.id)
    if (edit.original && (!current || questionContent(current) !== questionContent(edit.original)))
      throw Error('题目在其他页面已更新，请刷新后再保存')
    const result = correct(p, qs, edit)
    if (current) {
      const { favorite, unsure, inMistakes, memo } = current
      await db.questions.put({ ...result.question, favorite, unsure, inMistakes, memo })
    } else await db.questions.add(result.question)
    if (edit.block) await db.papers.put(result.paper)
  })
}
export async function renamePaper(id: string, title: string, subject?: string) {
  const name = title.trim()
  if (!name) throw Error('请输入试卷名称')
  await db.transaction('rw', [db.papers, db.sessions, db.questions], async () => {
    const paper = await db.papers.get(id)
    if (!paper) throw Error('试卷已移除')
    await db.papers.update(id, { title: name, subject: subject?.trim() || paper.subject })
    if (name === paper.title) return
    const ids = new Set(await db.questions.where('paperId').equals(id).primaryKeys())
    await db.sessions.toCollection().modify((s) => {
      if (
        s.name === paper.title &&
        s.category !== '随机' &&
        s.category !== '专项' &&
        s.ids.every((qid) => ids.has(qid))
      )
        s.name = name
    })
  })
}
export async function setSubjects(ids: string[], subject: string) {
  await db.transaction('rw', db.papers, async () => {
    for (const id of ids) {
      if (!(await db.papers.update(id, { subject: subject.trim() || '未分类' })))
        throw Error('部分试卷已移除，请刷新')
    }
  })
}
export async function removePapers(paperIds: string[]) {
  const selected = [...new Set(paperIds)]
  if (!selected.length) return
  await db.transaction('rw', db.tables, async () => {
    const papers = await db.papers.bulkGet(selected)
    if (papers.some((p) => !p)) throw Error('部分试卷已移除，请刷新后重新选择。')
    const questions = await db.questions.where('paperId').anyOf(selected).primaryKeys()
    const ids = new Set(questions)
    // Attempt IDs include their original index in a run. Retire affected runs as a unit,
    // but delete only the attempt rows belonging to the selected papers.
    await db.sessions.filter((s) => s.ids.some((id) => ids.has(id))).delete()
    await db.traces.where('qid').anyOf(questions).delete()
    for (const study of await db.studies.toArray()) {
      if (!study.ids.some((id) => ids.has(id))) continue
      if (!(await db.traces.where('run').equals(study.id).count())) await db.studies.delete(study.id)
      else await db.studies.update(study.id, { ids: study.ids.filter((id) => !ids.has(id)) })
    }
    await db.attempts.where('qid').anyOf(questions).delete()
    await db.questions.bulkDelete(questions)
    await db.papers.bulkDelete(selected)
  })
}
export function removePaper(id: string) {
  return removePapers([id])
}
export function clearAllData() {
  return db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
  })
}
function valid(condition: unknown): asserts condition {
  if (!condition) throw Error('备份结构或题目关联无效，原数据已保留')
}
const str = (v: unknown) => typeof v === 'string'
function validFigures(figures?: Figures) {
  return (
    figures === undefined ||
    (figures &&
      typeof figures === 'object' &&
      !Array.isArray(figures) &&
      Object.entries(figures).every(([key, f]) => /^〔图\d+〕$/.test(key) && isFigure(f)))
  )
}
export function checkBackup(raw: string, materials = new Set<string>()): Snapshot {
  const data: Snapshot = JSON.parse(raw)
  valid(data?.format === 'shiti-1' && [data.papers, data.questions, data.attempts].every(Array.isArray))
  const papers = new Set<string>(),
    qs = new Map<string, Question>(),
    ids = new Set<string>()
  for (const p of data.papers) {
    valid(
      p &&
        [p.id, p.file, p.title, p.subject].every(str) &&
        p.id &&
        !papers.has(p.id) &&
        Number.isFinite(p.added),
    )
    valid(p.expected === undefined || Number.isSafeInteger(p.expected))
    valid(p.expectedSource === undefined || str(p.expectedSource))
    valid(
      p.pending === undefined ||
        (Array.isArray(p.pending) &&
          p.pending.every(
            (b) =>
              b &&
              Number.isInteger(b.no) &&
              [b.key, b.kind, b.raw, b.reason].every(str) &&
              validFigures(b.figures),
          )),
    )
    if (p.originals !== undefined)
      valid(Array.isArray(p.originals) && p.originals.every((id) => materials.has(id)))
    valid(
      (p.pinned === undefined || typeof p.pinned === 'boolean') &&
        [p.lastRead, p.lastPractice].every((v) => v === undefined || Number.isFinite(v)),
    )
    papers.add(p.id)
  }
  for (const q of data.questions) {
    valid(q && papers.has(q.paperId) && str(q.id) && q.id && !qs.has(q.id) && types.includes(q.kind))
    valid(
      validFigures(q.figures) &&
        (q.raw === undefined || str(q.raw)) &&
        (q.explanationSource === undefined ||
          ['原卷', '手动', 'AI 已核对'].includes(q.explanationSource)),
    )
    valid(
      Number.isInteger(q.no) &&
        [q.answer, q.stem, q.explanation, q.note].every(str) &&
        Array.isArray(q.options) &&
        q.options.every(str),
    )
    valid(
      ['原卷', '手动', '待补充', '已核对'].includes(q.source) &&
        ['答对', '答错', '未答', '未知'].includes(q.history),
    )
    valid(
      typeof q.unsure === 'boolean' &&
        (q.inMistakes === undefined || typeof q.inMistakes === 'boolean') &&
        typeof q.favorite === 'boolean' &&
        q.stem &&
        Number.isFinite(q.points),
    )
    valid(written(q.kind) || q.kind === '判断题' || q.options.length >= 2)
    valid(!q.answer || normalize(q, q.answer) === q.answer)
    if (q.regions !== undefined) {
      valid(
        typeof q.originalId === 'string' &&
          materials.has(q.originalId) &&
          data.papers.find((p) => p.id === q.paperId)?.originals?.includes(q.originalId),
      )
      valid(
        Array.isArray(q.regions) &&
          q.regions.length &&
          q.regions.every(
            (r) =>
              r &&
              Number.isInteger(r.page) &&
              r.page >= 1 &&
              [r.x, r.y, r.w, r.h].every(Number.isFinite) &&
              r.x >= 0 &&
              r.y >= 0 &&
              r.w > 0 &&
              r.h > 0 &&
              r.x + r.w <= 1.00001 &&
              r.y + r.h <= 1.00001,
          ),
      )
    }
    valid(q.memo === undefined || str(q.memo))
    valid(q.reviewed === undefined || typeof q.reviewed === 'boolean')
    q.note = currentNote(q)
    qs.set(q.id, q)
  }
  for (const a of data.attempts) {
    valid(
      a &&
        qs.has(a.qid) &&
        str(a.id) &&
        !ids.has(a.id) &&
        str(a.given) &&
        str(a.key) &&
        Number.isFinite(a.time),
    )
    valid([true, false, null].includes(a.result))
    valid(a.rating === undefined || ['已掌握', '部分掌握', '不会'].includes(a.rating))
    ids.add(a.id)
  }
  if (data.paused === undefined) data.paused = []
  valid(Array.isArray(data.paused))
  const runs = new Set<string>()
  const keys = new Set<string>()
  for (const s of data.session ? [data.session, ...data.paused] : data.paused) {
    valid(
      s &&
        (s.key === 'current' || s.key === s.run) &&
        !keys.has(s.key) &&
        !runs.has(s.run) &&
        (s.updated === undefined || Number.isSafeInteger(s.updated)) &&
        (s.category === undefined || ['按卷', '随机', '专项', '浏览'].includes(s.category)) &&
        ['浏览', '练习'].includes(s.mode) &&
        str(s.name) &&
        str(s.run) &&
        !!s.run &&
        Array.isArray(s.ids) &&
        s.ids.every((id) => qs.has(id)) &&
        Number.isInteger(s.index) &&
        s.index >= 0 &&
        s.index < s.ids.length,
    )
    valid(
      s.deadline === undefined || (s.immersive && Number.isSafeInteger(s.deadline) && s.deadline > 0),
    )
    valid(
      s.remainingMs === undefined ||
        (s.immersive &&
          !s.submitted &&
          s.deadline === undefined &&
          Number.isSafeInteger(s.remainingMs) &&
          s.remainingMs >= 0),
    )
    valid(
      s.scratch === undefined ||
        (s.scratch &&
          typeof s.scratch === 'object' &&
          Object.entries(s.scratch).every(
            ([i, text]) => /^\d+$/.test(i) && Number(i) < s.ids.length && str(text),
          )),
    )
    valid(s.immersive === undefined || typeof s.immersive === 'boolean')
    if (s.immersive) {
      valid(s.mode === '练习' && new Set(s.ids).size === s.ids.length)
      if (s.submitted !== undefined)
        valid(Number.isSafeInteger(s.submitted) && s.submitted > 0 && s.drafts === undefined)
      else
        valid(
          Array.isArray(s.drafts) &&
            s.drafts.length === s.ids.length &&
            s.drafts.every((v) => typeof v === 'string' && v.length <= 2000),
        )
    } else valid(s.drafts === undefined && s.submitted === undefined)
    valid(
      s.selections === undefined ||
        (!s.immersive &&
          Array.isArray(s.selections) &&
          s.selections.length === s.ids.length &&
          s.selections.every(str)),
    )
    runs.add(s.run)
    keys.add(s.key)
  }
  if (data.studies === undefined && data.traces === undefined) {
    data.studies = []
    data.traces = []
  }
  valid(validateStudies(data.studies, data.traces, new Set(qs.keys())))
  valid(data.studies.every((a) => !runs.has(a.id) || a.origin === '自动'))
  return data
}
export async function restore(data: Snapshot, materials: Material[] = [], contents: Binary[] = []) {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
    if (materials.length) await db.materials.bulkAdd(materials)
    if (contents.length) await db.contents.bulkAdd(contents)
    await db.papers.bulkAdd(data.papers)
    await db.questions.bulkAdd(data.questions)
    await db.attempts.bulkAdd(data.attempts)
    if (data.paused?.length) await db.sessions.bulkAdd(data.paused)
    if (data.session) await db.sessions.put(data.session)
    if (data.studies?.length) await db.studies.bulkAdd(data.studies)
    if (data.traces?.length) await db.traces.bulkAdd(data.traces)
    if (!data.studies?.length)
      await migrateSessions(data.session ? [data.session, ...data.paused] : data.paused)
  })
}

// One auto archive per run. Update just the affected question, including unsubmitted drafts.
async function changeTrace(s: Session, qid: string, patch: Partial<Trace>, updated = Date.now()) {
  const run = s.run
  const prev = await db.traces.get([run, qid])
  // An input callback that arrives after grading cannot overwrite the submitted answer.
  if (prev?.result !== undefined && patch.given !== undefined && patch.result === undefined) return prev
  const row = { ...prev, ...patch, run, qid }
  const study = await db.studies.get(run)
  if (!meaningful(row)) {
    if (prev) await db.traces.delete([run, qid])
    if (study && !(await db.traces.where('run').equals(run).count())) await db.studies.delete(run)
    return row
  }
  if (!study)
    await db.studies.add({
      id: run,
      ids: s.ids,
      title: s.name + ' · ' + stamp(updated),
      updated,
      mode: s.mode,
      origin: '自动',
    })
  else await db.studies.update(run, { updated })
  await db.traces.put(row)
  return row
}
export type Writing = Pick<Trace, 'text' | 'ink' | 'paper' | 'overlays' | 'margins' | 'note'>
export function writeTrace(s: Session, qid: string, patch: Writing) {
  return db.transaction('rw', [db.sessions, db.studies, db.traces], async () => {
    const current = await db.sessions.get(s.key)
    if (
      !current ||
      current.run !== s.run ||
      current.submitted ||
      current.remainingMs !== undefined ||
      !current.ids.includes(qid)
    )
      throw Error('本轮已结束')
    return changeTrace(current, qid, patch)
  })
}
export async function copyStudy(run: string, title: string, keep: readonly Layer[]) {
  return db.transaction('rw', [db.studies, db.traces], async () => {
    const source = await db.studies.get(run)
    const id = crypto.randomUUID()
    const rows = (await db.traces.where('run').equals(run).toArray())
      .map((t) => ({ ...subset(t, keep), run: id }))
      .filter(meaningful)
    if (!source || !rows.length) throw Error('尚无所选内容，请先作答或添加批注。')
    await db.studies.add({
      ...source,
      id,
      origin: '快照',
      title: title.trim() || source.title,
      updated: Date.now(),
    })
    await db.traces.bulkAdd(rows)
    return id
  })
}
export function forgetStudies(studies: Study[], ending: Session[] = []) {
  return db.transaction('rw', [db.studies, db.traces, db.sessions], async () => {
    const ids = studies.map((a) => a.id)
    const current = await db.studies.bulkGet(ids)
    if (current.some((a, i) => a?.updated !== studies[i].updated))
      throw Error('所选存档已更新，请刷新后重新选择。')
    // Only end linked runs that the user saw in the confirmation, including legacy session keys.
    const targets = new Set(ids)
    const linked = await db.sessions.filter((s) => targets.has(s.run)).toArray()
    const expected = new Map(ending.map((s) => [s.run, s.key]))
    if (linked.length !== expected.size || linked.some((s) => expected.get(s.run) !== s.key))
      throw Error('关联的练习记录已变化，请刷新后重新选择。')
    if (linked.length) await db.sessions.bulkDelete(linked.map((s) => s.key))
    await db.traces.where('run').anyOf(ids).delete()
    await db.studies.bulkDelete(ids)
  })
}
