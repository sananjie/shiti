import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scan } from '../web/parse.ts'
import { proposals, promptFor } from '../web/model.ts'
import { newDraft, correct } from '../web/review.ts'
import {
  db,
  accept,
  snapshot,
  saveScans,
  saveCorrection,
  checkBackup,
  restore,
  setSubjects,
  submit,
} from '../web/db.ts'

test('混合录入 · 保留失败原文供导入后补全，兼容旧题库', async () => {
  const result = await scan({
    path: '科目/试卷.txt',
    text: '试卷\n0 /2题\n1.单选题 (1分)\n1 + 1 = ?\nA. 1\n2.判断题 (1分)\n地球是行星。\n正确答案：正确\n题目解析：地球绕太阳公转。',
  })
  assert.equal(result.failed, 1)
  assert.equal(result.questions[0].explanation, '地球绕太阳公转。')
  await saveScans([result])
  const copy = checkBackup(JSON.stringify(await snapshot()))
  const p = copy.papers[0]
  const block = p.pending[0]
  assert.ok(block.raw.includes('A. 1'))
  await restore(copy)
  const d = newDraft(p, copy.questions, block)
  assert.equal(d.stem, '1 + 1 = ?')
  assert.throws(() => correct(p, copy.questions, { question: d, block }), /完整选项/)
  d.options.push('2')
  d.answer = 'C'
  await assert.rejects(saveCorrection({ question: d, block }), /答案/)
  d.answer = 'B'
  await saveCorrection({ question: d, block })
  await assert.rejects(saveCorrection({ question: d, block }), /已补录/)
  const after = await snapshot()
  assert.equal(after.questions.length, 2)
  assert.equal(after.papers[0].pending.length, 0)
  const legacy = JSON.parse(JSON.stringify(after))
  delete legacy.papers[0].pending
  delete legacy.papers[0].expected
  for (const q of legacy.questions) {
    delete q.raw
    delete q.explanationSource
  }
  assert.equal(checkBackup(JSON.stringify(legacy)).questions.length, 2)
})
test('批量解析 · 拒绝冲突和重复，保留原卷答案及来源', async () => {
  const input = await scan({
    path: '旧题库/练习.txt',
    text: '例题\n1.单选题 (1分)\n1 + 2 = ?\nA. 2\nB. 3\n正确答案：B',
  })
  await saveScans([input])
  const [q] = input.questions
  assert.ok(promptFor([q], true).includes('"已有答案": "B"'))
  const { rows, warnings } = proposals(
    JSON.stringify([
      { id: q.id, answer: 'A', explanation: '冲突' },
      { id: q.id, explanation: '', reason: '缺少图片' },
      { id: q.id, explanation: '1 + 2 = 3' },
      { id: q.id, explanation: '第二次出现' },
    ]),
    [q],
    true,
    true,
  )
  assert.equal(rows.length, 1)
  assert.equal(warnings.length, 3)
  assert.match(rows[0].caution, /同一题返回多次/)
  assert.equal(rows[0].selected, false)
  rows[0].selected = true
  await accept(rows, true)
  const saved = await db.questions.get(q.id)
  assert.equal(saved.source, '原卷')
  assert.equal(saved.explanation, '1 + 2 = 3')
  assert.equal(saved.answer, 'B')
  assert.equal(saved.explanationSource, 'AI 已核对')
  await assert.rejects(accept(rows, true))
})
test('已答题的修正和批量分科不覆盖历史，只有勾选的试卷变更', async () => {
  const p = await scan({
    path: '临时/一.txt',
    text: '第一张\n1.判断题 (1分)\n一等于二。\n正确答案：错误',
  })
  const other = await scan({ path: '另一个科目/二.txt', text: '第二张\n1.判断题 (2分)\n二等于一。' })
  await saveScans([p, other])
  const [q] = p.questions
  const s = { key: 'current', run: 'x', index: 0, mode: '练习', name: '练习', ids: [q.id] }
  await db.sessions.put(s)
  await submit(s, '错误')
  await setSubjects([p.paper.id], '数学')
  assert.equal((await db.papers.get(other.paper.id)).subject, '另一个科目')
  const edit = { original: q, question: { ...q, stem: '一等于一。', answer: '正确' } }
  await saveCorrection(edit)
  const changed = await db.questions.get(q.id)
  const a = await db.attempts.get('x:0')
  assert.equal(a.key, '错误')
  assert.equal(a.result, true)
  assert.equal(changed.answer, '正确')
  assert.equal(changed.source, '手动')
  assert.equal((await db.papers.get(p.paper.id)).subject, '数学')
  assert.equal((await db.sessions.get('current')).ids[0], q.id)
  await assert.rejects(saveCorrection(edit))
  await setSubjects([p.paper.id], '未分类')
  assert.equal((await db.papers.get(p.paper.id)).subject, '未分类')
})
