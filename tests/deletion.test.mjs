import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  db,
  remember,
  submit,
  saveScans,
  removePapers,
  clearAllData,
  snapshot,
  restore,
  checkBackup,
} from '../web/db.ts'
import { scan } from '../web/parse.ts'

test('批量删除 · 事务回滚、跨卷进度、其他科目的收藏与记录，以及备份恢复', async () => {
  const papers = await Promise.all(
    ['甲', '乙', '丙'].map((title) =>
      scan({ path: title + '/模拟.txt', text: title + '\n1.判断题 测试\n正确答案：正确' }),
    ),
  )
  const [a, b, c] = papers.map((s) => s.questions[0])
  c.favorite = true
  await saveScans(papers)
  for (const [run, ids] of [
    ['混合', [a.id, c.id]],
    ['独立', [c.id]],
    ['乙卷', [b.id]],
  ]) {
    const s = await remember({ key: run, run, ids, name: run, index: 0, mode: '练习' }, true)
    await submit(s, '错误')
  }
  const backup = await snapshot()
  await removePapers([])
  await assert.rejects(removePapers([a.paperId, '不存在']))
  assert.deepEqual(await snapshot(), backup)
  await removePapers([a.paperId, a.paperId, b.paperId])
  const after = checkBackup(JSON.stringify(await snapshot()))
  assert.deepEqual(
    after.papers.map((p) => p.id),
    [c.paperId],
  )
  assert.deepEqual(after.questions, JSON.parse(JSON.stringify([{ ...c, inMistakes: true }])))
  assert.deepEqual(
    after.attempts.map((a) => a.qid),
    [c.id],
  )
  assert.equal(after.session.run, '独立')
  assert.equal(after.paused.length, 0)
  await clearAllData()
  assert.deepEqual(
    await Promise.all(db.tables.map((t) => t.count())),
    db.tables.map(() => 0),
  )
  await restore(backup)
  assert.deepEqual(await snapshot(), backup)
  db.close()
})
