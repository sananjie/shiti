import { shallowRef, ref, toRaw } from 'vue'
import { writeTrace, type Writing } from './db.ts'
import { traceMap, type Trace } from './study.ts'
import type { Session } from './model.ts'

export function useWriting(session: Session, rows: Trace[]) {
  const notes = shallowRef(traceMap(rows, session.run))
  const savingInk = ref(0)
  const errors = ref(new Set<string>())
  const unsaved = new Map<string, Writing>()
  function write(qid: string, patch: Writing) {
    const t = { run: session.run, qid, ...notes.value.get(qid), ...patch }
    notes.value = new Map(notes.value).set(qid, t)
    const update = { ...unsaved.get(qid), ...patch }
    unsaved.set(qid, update)
    savingInk.value++
    void writeTrace(toRaw(session), qid, update)
      .then(() => {
        if (unsaved.get(qid) === update) {
          errors.value.delete(qid)
          unsaved.delete(qid)
        }
      })
      .catch(() => errors.value.add(qid))
      .finally(() => savingInk.value--)
  }
  function retry() {
    for (const id of [...errors.value]) write(id, {})
  }
  return { notes, write, savingInk, errors, retry }
}
