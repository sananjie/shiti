import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import Dexie from 'dexie'
import { unzipSync, strFromU8 } from 'fflate'
import {
  db,
  snapshot,
  restore,
  checkBackup,
  saveDraft,
  remember,
  submitSheet,
  submit,
  accept,
} from '../web/db.ts'
import { currentNote, correct, letterWarning, attention } from '../web/review.ts'
import { scan, scanBatch } from '../web/parse.ts'
import { packTasks, bundle, reviewFiles } from '../web/aiFiles.ts'

const problem = await scan({
  path: '计原/Chapter02.txt',
  text: 'Chapter02\n1.单选题 (4分)\nALU的核心部件是(C)。\nA. 移位器\nB. 加法器\nC. 多路选择器\nD. 寄存器\n正确答案：B',
})
const legacy = { ...problem.questions[0], stem: 'ALU的核心部件是()。' }
const sample = await scan({
  path: 'Java/课后练习.txt',
  text: 'Java 课后练习\n1.单选题 (5分)\n选择 Java\nA. Java\nB. C\n正确答案：A\n2.多选题 (5分)\n选两个\nA. 一\nB. 二\nC. 三\n正确答案：A,C\n3.判断题 (2分)\n本题无答案\n4.填空题 (3分)\n2+3=____\n正确答案：5\n5.判断题 (2分)\n可跳过\n正确答案：正确',
})
const base = {
  format: 'shiti-1',
  papers: [problem.paper, sample.paper],
  questions: [legacy, ...sample.questions],
  attempts: [],
  paused: [],
}
test('历史题库从版本 1 升级，清理已经改正的括号提示，保留原文及其他提示', async () => {
  const old = new Dexie('shiti-local')
  old
    .version(1)
    .stores({ papers: 'id,subject', questions: 'id,paperId', attempts: 'id,qid,time', sessions: 'key' })
  assert.equal(legacy.note, letterWarning)
  await old.papers.add(problem.paper)
  await old.questions.add(legacy)
  old.close()
  const updated = await snapshot()
  const q = updated.questions[0]
  assert.equal(q.note, '')
  assert.ok(q.raw.includes('(C)'))
  assert.equal(attention(updated.papers[0], updated.questions), 0)
  assert.equal((await db.questions.get(q.id)).note, '')
  const result = correct(problem.paper, problem.questions, {
    original: problem.questions[0],
    question: legacy,
  })
  assert.equal(result.question.note, '')
  assert.equal(
    currentNote({ ...legacy, note: '题目可能缺图或表，' + letterWarning + '，可能有合并选项' }),
    '题目可能缺图或表，可能有合并选项',
  )
  assert.equal(currentNote({ ...legacy, stem: '试题（ B ）' }), letterWarning)
  assert.equal(checkBackup(JSON.stringify(base)).questions[0].note, '')
})
test('沉浸练习 · 暂存、跨页改答、备份恢复、整卷交卷事务、缺答案和未答分开统计', async () => {
  await restore(checkBackup(JSON.stringify(base)))
  const ids = sample.questions.map((q) => q.id)
  assert.equal(ids.length, 5)
  const initial = {
    mode: '练习',
    key: 'test',
    run: 'test',
    name: '模拟',
    index: 0,
    immersive: true,
    ids,
    drafts: ids.map(() => ''),
  }
  const first = await remember(initial, true)
  await assert.rejects(submit(first, 'B'))
  await saveDraft(first, 'B')
  const second = await remember({ ...first, index: 1 })
  assert.equal(second.drafts[0], 'B')
  await saveDraft(second, 'C,A')
  await saveDraft({ ...second, index: 2 }, '错误')
  await saveDraft({ ...second, index: 3 }, ' 5 ')
  await saveDraft(first, 'A')
  assert.equal(await db.attempts.count(), 0)
  const before = await snapshot()
  const bad = structuredClone(before)
  bad.session.drafts.pop()
  assert.throws(() => checkBackup(JSON.stringify(bad)))
  await restore(checkBackup(JSON.stringify(before)))
  db.close()
  await db.open()
  const resumed = (await snapshot()).session
  assert.deepEqual(resumed.drafts, ['A', 'C,A', '错误', ' 5 ', ''])
  await assert.rejects(submitSheet(resumed, initial.drafts), /已变化/)
  assert.equal(await db.attempts.count(), 0)
  await Promise.all([submitSheet(resumed, resumed.drafts), submitSheet(resumed, resumed.drafts)])
  const end = await snapshot()
  assert.ok(end.session.submitted)
  assert.equal(end.session.drafts, undefined)
  assert.equal(end.attempts.length, 4)
  assert.deepEqual(
    end.attempts.map((a) => a.result),
    [true, true, null, true],
  )
  assert.ok(!end.attempts.some((a) => a.qid === ids[4]))
  await assert.rejects(saveDraft(resumed, 'B'))
  const back = await remember({ ...resumed, index: 0 })
  assert.equal(back.submitted, end.session.submitted)
  assert.equal(back.drafts, undefined)
  assert.doesNotThrow(() => checkBackup(JSON.stringify(end)))
})
test('分卷、智能分包及 ZIP 解压 · 题序完整，未导出私有标记、作答或原文', () => {
  const data = base.questions.map((q) => ({
    ...q,
    raw: '私有原文',
    unsure: true,
    favorite: true,
    history: '答错',
  }))
  const parts = packTasks(base.papers, data, '答案与解析', '智能分包', 2)
  assert.deepEqual(
    parts.map((p) => p.count),
    [2, 2, 2],
  )
  const files = unzipSync(bundle(parts))
  const records = Object.values(files).flatMap((bytes) =>
    JSON.parse(strFromU8(bytes).split('## 题目数据')[1]),
  )
  assert.deepEqual(
    records.map((r) => r.id),
    base.questions.map((q) => q.id),
  )
  assert.ok(
    records.every((r) => !('raw' in r) && !('history' in r) && !('favorite' in r) && !('unsure' in r)),
  )
  assert.equal(records[0].已有答案, 'B')
  assert.equal(records[3].任务, '补答案和解析')
  assert.equal(packTasks(base.papers, data, '答案与解析', '智能分包', 20, 50).length, 6)
  assert.equal(packTasks(base.papers, data, '仅补答案', '合并一份')[0].count, 1)
  assert.deepEqual(
    packTasks(base.papers, data, '仅补解析', '按卷导出').map((p) => p.count),
    [1, 4],
  )
})
test('批量回传 · 核对多卷结果、重复、冲突、漏题、格式异常和只保存选中项', async () => {
  await restore(checkBackup(JSON.stringify(base)))
  const [a, b, c, d, e, f] = base.questions
  const source = (items) => ({ name: 'replies.json', text: JSON.stringify(items) })
  const result = reviewFiles(
    [
      source([
        { id: a.id, explanation: '运算器说明' },
        { id: b.id, answer: 'B', explanation: '冲突' },
        { id: c.id, explanation: '说法一' },
        { id: d.id, answer: '错', explanation: '例子' },
      ]),
      source({
        items: [
          { id: c.id, explanation: '说法二' },
          { id: e.id, reason: '条件不足' },
          { id: a.id, explanation: '运算器说明' },
          { id: 'other-id', answer: 'A' },
        ],
      }),
      { name: 'broken.json', text: '[{"id":' },
    ],
    base.questions,
    '答案与解析',
  )
  assert.equal(result.warnings.length, 3)
  assert.deepEqual(
    result.missing.map((q) => q.id),
    [f.id],
  )
  assert.deepEqual(
    result.issues.map((v) => v.q.id),
    [b.id, c.id, e.id],
  )
  assert.deepEqual(
    result.rows.map((r) => r.q.id),
    [a.id, d.id],
  )
  assert.ok(result.rows.every((r) => !r.selected))
  result.rows[0].selected = true
  await accept(result.rows, true)
  const saved = await db.questions.get(a.id)
  assert.equal(saved.explanation, '运算器说明')
  assert.equal(saved.answer, 'B')
  assert.equal(saved.source, '原卷')
  assert.equal((await db.questions.get(d.id)).answer, '')
  const missed = packTasks(base.papers, result.missing, '答案与解析', '合并一份')
  assert.equal(missed.length, 1)
  assert.equal(missed[0].count, 1)
  assert.ok(missed[0].text.includes(f.id))
})
const path = './计算复习资料/'
test('本机教材实测 · 三科全部试卷导出再按 id 匹配，不联网', { skip: !existsSync(path) }, async () => {
  const files = readdirSync(path, { recursive: true }).filter((name) =>
    name.toLowerCase().endsWith('.txt'),
  )
  const scans = (
    await scanBatch(
      files.map((name) => ({ path: name, text: readFileSync(path + name, 'utf8') })),
      [],
    )
  ).filter((s) => !s.skipped)
  const papers = scans.map((s) => s.paper),
    questions = scans.flatMap((s) => s.questions)
  const parts = packTasks(papers, questions, '仅补解析', '智能分包')
  const unpacked = Object.entries(unzipSync(bundle(parts))).map(([name, bytes]) => {
    const data = JSON.parse(strFromU8(bytes).split('## 题目数据')[1])
    return {
      name,
      text: JSON.stringify(data.map((q) => ({ id: q.id, explanation: '模拟返回，仅用于测试匹配' }))),
    }
  })
  const result = reviewFiles(unpacked, questions, '仅补解析')
  assert.equal(result.rows.length, questions.filter((q) => q.answer && !q.explanation).length)
  assert.equal(result.warnings.length + result.missing.length + result.issues.length, 0)
  assert.ok(result.rows.every((r) => r.explainOnly && !r.selected))
})
