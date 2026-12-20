import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { parseReply, proposals } from '../web/model.ts'
import { scan } from '../web/parse.ts'
import {
  db,
  checkBackup,
  restore,
  snapshot,
  submit,
  saveScans,
  remember,
  removePaper,
} from '../web/db.ts'

const rich = (source) => source.replace(/^  /gm, '&#x20; ').replace(/\n/g, '\\\r\n')
test('AI 粘贴 · 清理换行和缩进，保留字符串的引号、Java 换行和路径', () => {
  const record = {
    id: 'e1b7b9e1312b8c6d376e4832-1',
    answer: 'A',
    explanation: 'String s = "abc";\nC:\\java\\new\\test &#x20; \\n',
  }
  const source = JSON.stringify([record], null, 2)
  assert.deepEqual(parseReply(source), { value: [record], cleaned: false })
  assert.deepEqual(parseReply('前言\n\x60\x60\x60json\n' + rich(source) + '\n\x60\x60\x60').value, [
    record,
  ])
  assert.throws(() => parseReply(rich(source.slice(0, -1))), /无法读取/)
  const result = proposals(
    rich(source),
    [{ id: record.id, kind: '单选题', options: ['一', '二'], answer: '', explanation: '' }],
    true,
  )
  assert.equal(result.rows[0].explanation, record.explanation)
  assert.equal(result.rows[0].selected, false)
})
const path = '计算复习资料/计原学习资料/exam1.txt'
const file = '.local/计原-Chapter01-解析1-10.json'
test(
  '计原 Chapter01 · 10 条带行尾反斜线的解析均按原 ID 匹配',
  { skip: !existsSync(path) || !existsSync(file) },
  async () => {
    const { questions } = await scan({ path, text: readFileSync(path, 'utf8') })
    const data = JSON.parse(readFileSync(file, 'utf8'))
    const result = proposals(rich(JSON.stringify(data, null, 2)), questions, true, true)
    assert.equal(result.cleaned, true)
    assert.equal(result.rows.length, 10)
    assert.deepEqual(
      result.rows.filter((row) => row.caution).map((row) => row.q.no),
      [2, 6],
    )
    assert.ok(
      result.rows.every(
        (row, i) =>
          row.answer === questions[i].answer && row.explanation === data[i].explanation && !row.selected,
      ),
    )
  },
)
test('旧版 current 与新练习并存 · 恢复位置、题序、备份及删除隔离', async () => {
  const a = await scan({
    path: 'Java/a.txt',
    text: '原卷\n1.判断题 (1分)\n第一题\n正确答案：正确\n2.判断题 (1分)\n第二题\n正确答案：错误',
  })
  const b = await scan({ path: '计原/b.txt', text: '原卷二\n1.判断题 (1分)\n测试\n正确答案：正确' })
  await saveScans([a, b])
  const first = {
    key: 'current',
    run: 'old',
    mode: '练习',
    ids: a.questions.map((q) => q.id),
    index: 1,
    name: '原卷',
  }
  await db.sessions.put(first)
  const old = await snapshot()
  delete old.paused
  await restore(checkBackup(JSON.stringify(old)))
  await submit(first, '错误')
  const other = {
    key: 'shuffle',
    run: 'shuffle',
    mode: '练习',
    ids: [b.questions[0].id, first.ids[0]],
    index: 0,
    name: '随机练习',
    category: '随机',
  }
  await remember(other, true)
  const browsing = {
    key: 'read',
    run: 'read',
    mode: '浏览',
    ids: [first.ids[0]],
    index: 0,
    name: '原卷',
    category: '浏览',
  }
  await remember(browsing, true)
  const current = await snapshot()
  assert.equal(current.session.key, 'read')
  assert.deepEqual(
    current.paused.map((s) => s.run),
    ['shuffle', 'old'],
  )
  await remember(current.paused[1])
  const before = await snapshot()
  assert.equal(before.session.index, 1)
  assert.equal(before.session.run, 'old')
  assert.equal((await submit(before.session, '正确')).given, '错误')
  await restore(checkBackup(JSON.stringify(before)))
  db.close()
  await db.open()
  const restored = await snapshot()
  assert.equal(restored.session.run, 'old')
  assert.deepEqual(restored.paused.find((s) => s.run === 'shuffle').ids, other.ids)
  await removePaper(b.paper.id)
  const after = await snapshot()
  assert.equal(after.session.run, 'old')
  assert.equal(after.paused[0].run, 'read')
  assert.equal(after.paused.length, 1)
  assert.equal(after.attempts.length, 1)
})
