import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareRecognition, importRisks, suggestSplit } from '../web/recognition.ts'
import { cleanOcr, laneCount } from '../web/ocr.ts'
import { readSources } from '../web/folders.ts'
import { scan } from '../web/parse.ts'
import { newDraft, correct } from '../web/review.ts'
import { grade } from '../web/model.ts'
import { saveScans, snapshot, checkBackup } from '../web/db.ts'
import { scanPage } from '../web/scanLayout.ts'
import { applyScans, layoutScan } from '../web/layout.ts'

test('扫描原卷 · 按缩进保留续行，密集彩色批改提示换卷，仍可手动框选', () => {
  const width = 500,
    height = 640
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const canvas = { width, height, getContext: () => ({ getImageData: () => ({ data }) }) }
  function rect(x, y, w, h, color = [0, 0, 0]) {
    for (let i = y; i < y + h; i++) for (let j = x; j < x + w; j++) data.set(color, (i * width + j) * 4)
  }
  for (const y of [40, 150, 260]) {
    rect(20, y, 9, 16)
    rect(45, y, 300, 16)
    rect(45, y + 32, 220, 16)
  }
  const page = scanPage(canvas, 1)
  assert.equal(page.regions.length, 3)
  assert.ok(page.regions.every((r) => r.h * height >= 48 && r.h * height < 110))
  for (let y = 0; y < height; y += 10) rect(110, y, 28, 8, [200, 20, 20])
  const layout = { id: 'test', cuts: [], pages: 1, expected: 0, warnings: [] }
  applyScans(layout, [scanPage(canvas, 1)])
  const file = new File([], 'sample.pdf')
  assert.match(layoutScan(file, layout, 'test', 'test').skipped, /笔迹/)
  layout.cuts.push({ regions: [page.regions[0]], number: 1, kind: '解答题' })
  assert.equal(layoutScan(file, layout, 'test', 'test').skipped, '')
})

const phone = (lines) => '08:18 Ci 4 和 Ed\n《 测试 nes\nAL L7L7 品\n' + lines + '\nA v 下一题'
const run = (lines, single = false) =>
  scan({
    path: '毛概/扫描文档.pdf',
    ocr: 'recognized',
    ...prepareRecognition(
      lines.map((text) => ({ text: cleanOcr(text) })),
      single,
    ),
  })
test('截图卷 · 手机页眉、分值、判断选项、黏连标签与状态栏均按页区分', async () => {
  const pages = [
    phone('10. 判断题 (| 分 ) =\n价值是一切劳动产品所共有的社会属性。\nA 正确\nB 错误\n答案：B'),
    phone(
      '9. 多选题 (2分)\n+\n题干文字（）\nA 国家用先进的技术和装备发展农业经济\nB 遵循自愿互利\nC学习\nD 其他\n答案：AB',
    ),
  ]
  const s = await run(pages)
  assert.equal(s.paper.title, '扫描文档')
  assert.equal(s.paper.expected, 2)
  assert.equal(s.failed, 0)
  assert.equal(s.questions[0].stem, '价值是一切劳动产品所共有的社会属性。')
  assert.equal(s.questions[0].points, 1)
  assert.equal(s.questions[0].answer, '错误')
  assert.deepEqual(s.questions[1].options, [
    '国家用先进的技术和装备发展农业经济',
    '遵循自愿互利',
    '学习',
    '其他',
  ])
  assert.equal(s.questions[1].stem, '题干文字（）')
  assert.deepEqual(importRisks(s), [])
  assert.doesNotMatch(JSON.stringify(s.questions), /08:18|测试 nes|下一题|L7L7/)
  const many = await run(
    Array.from({ length: 40 }, (_, i) => phone(i + 1 + '. 判断题\n第' + (i + 1) + '项。\nA正确\nB错误')),
  )
  assert.equal(many.questions.length, 40)
  assert.equal(many.failed, 0)
  assert.equal(many.questions[39].stem, '第40项。')
})
test('一次性原文、带标签的个人信息、缺题、重复题号、低置信度和乱码告警', async () => {
  const source = prepareRecognition(
    [
      {
        text: cleanOcr('姓名：张三 学号：20250119\n1.判断题\n水是液体。\n电话信息\n手机号：13500111111'),
      },
      { text: '1.判断题\n保留�内容', confidence: 20 },
      { text: '3.判断题\n另外一道题。' },
      { text: '' },
      { text: '判断题\n又一道题。' },
    ],
    true,
  )
  assert.match(source.recognition.original, /张三/)
  assert.equal(source.recognition.masked, 3)
  const s = await scan({ path: '原卷.pdf', ocr: 'recognized', ...source })
  assert.equal(s.questions.length, 4)
  assert.equal(new Set(s.questions.map((q) => q.no)).size, 4)
  assert.equal(s.questions[2].no, 3)
  const risks = importRisks(s).join(' ')
  for (const msg of ['可信度偏低', '没有识别到正文', '重复', '乱码', '缺少题号', '与预期不符'])
    assert.ok(risks.includes(msg), risks)
  await saveScans([s])
  assert.doesNotMatch(JSON.stringify(await snapshot()), /张三|20250119|13500111111/)
})
test('主观题 · 数学小题、多行参考解答、手动核对、旧题型与备份', async () => {
  const s = await scan({
    path: '试题.txt',
    text: '一、证明题\n1. 求证不等式\n（1）写出条件\n（2）证明\n答案：化简\n第二步\n解析：由条件可得。\n2. 计算题 求 3 × 4。\n3. 简答题 请描述。\n4. 论述题 论述题干。\n5. 问答题 请回答。\n6. 编程题 写一个函数。\n7. 材料分析题 分析材料。\n8. 解答题 画图。',
  })
  assert.equal(s.questions.length, 8)
  const [q] = s.questions
  assert.match(q.stem, /（2）证明/)
  assert.equal(q.answer, '化简\n第二步')
  assert.equal(q.explanation, '由条件可得。')
  assert.ok(s.questions.every((x) => x.options.length === 0))
  assert.equal(grade(q, '相同思路'), null)
  assert.equal(grade(q, q.answer), null)
  assert.equal(newDraft(s.paper, []).kind, '解答题')
  await saveScans([s])
  assert.ok(
    checkBackup(JSON.stringify(await snapshot())).questions.some((item) => item.kind === '计算题'),
  )
})
test('截图卷优先分配原题号，提示未能拆分的选项，跳过 PDF 文字层', async () => {
  const s = await run(['判断题 首张没读到题号。', '1.多选题 题干\nA 第一项\nB 第二项\nn 第四项'], true)
  assert.deepEqual(
    s.questions.map((q) => q.no),
    [2, 1],
  )
  assert.match(importRisks(s).join(' '), /选项粘连/)
  const old = s.questions[1]
  const edited = correct(s.paper, s.questions, {
    original: old,
    question: { ...old, stem: old.stem + '。' },
  })
  assert.equal(edited.question.note, old.note)
  assert.ok(!edited.question.reviewed)
  assert.match(importRisks({ ...s, questions: edited.questions }).join(' '), /选项粘连/)
  const docs = await readSources(
    [{ path: '扫描卷.pdf', open: async () => new File(['no text layer'], '扫描卷.pdf') }],
    undefined,
    async () => ({ text: '来自图片', empty: [] }),
    true,
  )
  assert.equal(docs[0].text, '来自图片')
})
test('截图选项按顺序修复，旧题须保存订正后才清除警告', async () => {
  const s = await run([
    '《 测试。\n6, 多选题 (10 分 ) 昌\n~\n含义是（）\nA 甲\nB 乙\nc 丙\nD 丁\n全 v 下一题',
  ])
  assert.equal(s.questions[0].stem, '含义是（）')
  assert.deepEqual(s.questions[0].options, ['甲', '乙', '丙', '丁'])
  const old = {
    ...s.questions[0],
    stem: '《 测试。\n(10分) 昌\n含义是（）',
    options: ['甲', '乙\n< 丙\nn 丁\n全 v 下一题'],
    note: '可能有合并选项',
  }
  const split = suggestSplit(old.stem, old.options)
  assert.deepEqual(split, { stem: '含义是（）', options: ['甲', '乙', '丙', '丁'] })
  const { question } = correct(s.paper, [old], { original: old, question: { ...old, ...split } })
  assert.equal(question.reviewed, true)
  assert.equal(question.note, '')
  assert.equal(old.note, '可能有合并选项')
})
test('并行度受页数、设备内存和可用核心限制', () => {
  assert.equal(laneCount(1, 8, 8), 1)
  assert.equal(laneCount(10, 2, 8), 1)
  assert.equal(laneCount(40, 8, 2), 1)
  assert.equal(laneCount(40, 8, 8), 2)
})
