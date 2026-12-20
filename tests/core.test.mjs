import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { scanBatch, scan } from '../web/parse.ts'
import { normalize, grade, proposals, promptFor } from '../web/model.ts'
import { db, snapshot, restore, saveScans, checkBackup, submit, accept, removePaper } from '../web/db.ts'

const input = {
  path: '示例/模拟.txt',
  text: '测试\n1.单选题 (1分)\n1+1等于多少\nA. 1\nB. 2\n正确答案：B\n2.多选题 (2分)\n选择偶数\nA. 2\nB. 3\nC. 4\n3.判断题 (1分)\n水是液体。\n正确答案：正确\n4.填空题 (1分)\n1+2=____\n正确答案：\n填空1 : 3',
}
const paper = await scan(input)
const [one, many, tf, blank] = paper.questions
test('四种题型、顺序无关的多选与待判分', () => {
  assert.equal(paper.questions.length, 4)
  assert.equal(grade(one, 'B'), true)
  assert.equal(grade(one, 'A'), false)
  assert.equal(grade(many, 'A,C'), null)
  assert.equal(normalize(many, 'C、A'), 'A,C')
  assert.equal(normalize(many, 'C,E'), '')
  assert.equal(normalize(many, 'A,A'), '')
  assert.equal(grade(tf, '对'), true)
  assert.equal(grade(blank, ' 3 '), true)
})
test('扫描重复卷、题号缺失、选项不全', async () => {
  const issue = await scan({ path: 'x', text: '试卷\n0 /2题\n1.单选题 (1分)\n题干\nA. 一' })
  assert.equal(issue.failed, 1)
  assert.ok(issue.notices.length >= 2)
  assert.ok((await scanBatch([input, input], []))[1].skipped)
})
test('两次点击只记一次，重新做十次有十条记录，恢复备份后仍可追溯', async () => {
  await saveScans([paper])
  for (let i = 0; i < 10; i++) {
    const s = {
      key: 'current',
      run: crypto.randomUUID(),
      index: 0,
      ids: [one.id],
      mode: '练习',
      name: '重练',
    }
    await db.sessions.put(s)
    await Promise.all([submit(s, i % 2 ? 'A' : 'B'), submit(s, i % 2 ? 'A' : 'B')])
  }
  db.close()
  await db.open()
  const copy = JSON.stringify(await snapshot())
  const state = checkBackup(copy)
  assert.equal(state.attempts.length, 10)
  assert.equal(state.attempts.filter((a) => a.result).length, 5)
  assert.equal(new Set(state.attempts.map((a) => a.qid)).size, 1)
  assert.throws(() => checkBackup(JSON.stringify({ ...state, questions: [] })))
  await removePaper(paper.paper.id)
  assert.equal(await db.attempts.count(), 0)
  await restore(state)
  assert.equal(await db.attempts.count(), 10)
  assert.equal((await snapshot()).session.run, state.session.run)
  await assert.rejects(restore({ ...state, attempts: [...state.attempts, state.attempts[0]] }))
  assert.equal(await db.attempts.count(), 10)
})
test('AI 返回预览，忽略未确认、错误题号和无效选项，已有答案不覆盖', async () => {
  assert.ok(promptFor([many]).includes(many.id))
  const { rows, warnings } = proposals(
    JSON.stringify([
      { id: many.id, answer: 'C,A', explanation: '偶数' },
      { id: one.id, answer: 'A' },
      { id: 'unknown', answer: 'A' },
      { id: many.id, answer: 'D' },
    ]),
    paper.questions,
    true,
  )
  assert.equal(warnings.length, 3)
  assert.equal(rows[0].selected, false)
  assert.equal(proposals('2. C,A', paper.questions, false).rows[0].answer, 'A,C')
  await accept(rows, true)
  assert.equal((await db.questions.get(many.id)).answer, '')
  rows[0].selected = true
  await accept(rows, true)
  assert.equal((await db.questions.get(many.id)).answer, 'A,C')
  assert.equal((await db.questions.get(one.id)).answer, 'B')
  await assert.rejects(accept(rows, true))
})
const dir = './计算复习资料/'
test(
  '本机三科原始样本回归',
  {
    skip:
      !existsSync(dir) ||
      readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.txt')).length !== 23,
  },
  async () => {
    const inputs = readdirSync(dir, { recursive: true })
      .filter((f) => f.endsWith('.txt'))
      .map((path) => ({ path, text: readFileSync(dir + path, 'utf8') }))
    const sheets = (await scanBatch(inputs, [])).filter((s) => !s.skipped)
    const qs = sheets.flatMap((s) => s.questions)
    assert.equal(sheets.length, 20)
    assert.equal(qs.length, 466)
    assert.equal(qs.filter((q) => q.answer).length, 304)
    for (const [history, n] of Object.entries({ 答错: 55, 未答: 150, 未知: 16, 答对: 245 }))
      assert.equal(qs.filter((q) => q.history === history).length, n)
    assert.deepEqual(qs.find((q) => q.stem.includes('Unicode 是 65')).options, [
      '66',
      'A1',
      'B',
      '非法表达式',
    ])
    assert.equal(qs.filter((q) => q.kind === '填空题' && q.answer).length, 4)
    assert.ok(qs.some((q) => q.note.includes('缺图')))
  },
)
