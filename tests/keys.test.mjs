import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { strToU8, zipSync } from 'fflate'
import { readDocument, readSelection } from '../web/folders.ts'
import { matchKey } from '../web/answerKey.ts'
import { checkPictures, cleanOcr } from '../web/ocr.ts'
import { scan } from '../web/parse.ts'

const { questions } = await scan({
  path: '期末.txt',
  text: '1. 单选题 第一题 A. 苹果 B. 香蕉\n2. 多选题 第二题 A. 甲 B. 乙 C. 丙\n3. 判断题 第三题\n4. 填空题 第四题____\n5. 判断题 第五题\n答案：正确',
})
const match = (text, explain = false) => matchKey({ path: '答案.txt', text }, questions, explain)
const read = (name, bytes) => readDocument(new File([bytes], name), name, () => {}, true)

test('答案文件 · 按指定试卷的题号匹配，多题同行、附带解析、冲突和重复', () => {
  assert.equal(questions.length, 5)
  const { rows, warnings, missing } = match(
    '参考答案\n1. B 2. AC 3. 正确\n第4题 答案：3.14【解析】保留两位小数。\n5. 错误\n8. B',
  )
  assert.deepEqual(
    rows.map((r) => r.answer),
    ['B', 'A,C', '正确', '3.14'],
  )
  assert.equal(rows[3].explanation, '保留两位小数。')
  assert.ok(rows.every((r) => !r.selected))
  assert.deepEqual(missing, [])
  assert.equal(warnings.length, 2)
  assert.match(warnings[0], /冲突/)
  const duplicate = match('1. B\n1. A\n2. AD')
  assert.equal(duplicate.rows.length, 0)
  assert.match(duplicate.warnings[0], /重复/)
  assert.deepEqual(duplicate.missing, [1, 2, 3, 4])
  assert.throws(
    () => matchKey({ text: '1. A', path: 'x' }, [questions[0], { ...questions[1], paperId: 'other' }]),
    /一套试卷/,
  )
})
test('答案文件 · 题号范围必须对应等量的选项，补解析时不覆盖答案', () => {
  assert.deepEqual(
    match('1-3 BA√').rows.map((r) => r.answer),
    ['B', 'A', '正确'],
  )
  assert.equal(match('1-3 AA').rows.length, 0)
  assert.equal(match('5. 错误 解析：试题有误', true).rows.length, 0)
  assert.equal(match('5. 正确 1. B', true).rows.length, 0)
  const fill = [{ ...questions[3], answer: '9' }]
  assert.equal(matchKey({ path: '参考.txt', text: '4. 8\n解析：冲突' }, fill, true).rows.length, 0)
  assert.equal(
    matchKey({ path: '参考.txt', text: '4. 9\n解析：推导' }, fill, true).rows[0].explanation,
    '推导',
  )
  const [explanation] = match('5. 正确 解析：判断依据。', true).rows
  assert.equal(explanation.answer, '正确')
  assert.equal(explanation.explanation, '判断依据。')
  assert.equal(explanation.explainOnly, true)
})
test('答案文件 · 横向和纵向的 CSV 不要求题干，正常题库入口继续检查题干', async () => {
  const table = '题号,参考答案,解析\n1,B,第一题依据\n3,错,第三题依据\n,"A,C",缺题号'
  const [vertical] = await read('参考.csv', table)
  assert.equal(matchKey(vertical, questions).rows[0].explanation, '第一题依据')
  assert.deepEqual(matchKey(vertical, questions).missing, [2, 4])
  assert.ok((await readSelection([new File([table], '参考.csv')]))[0].issue.includes('题干'))
  const [horizontal] = await read('横向.csv', '题号,1,2,3\n答案,A,AC,正确')
  assert.deepEqual(
    matchKey(horizontal, questions).rows.map((r) => r.answer),
    ['A', 'A,C', '正确'],
  )
  const [bad] = await read('缺题号.csv', '答案,解析\nB,说明')
  assert.throws(() => matchKey(bad, questions), /题号/)
})
test('答案文件 · 不混入另一张 Excel 工作表的答案，支持 Word 答案表', async () => {
  globalThis.DOMParser = new JSDOM().window.DOMParser
  const sheet = (answer) =>
    strToU8(
      '<worksheet><sheetData><row><c t="inlineStr"><is><t>题号</t></is></c><c t="inlineStr"><is><t>答案</t></is></c></row><row><c><v>1</v></c><c t="inlineStr"><is><t>' +
        answer +
        '</t></is></c></row></sheetData></worksheet>',
    )
  const workbook = zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook><sheets><sheet name="甲"/><sheet name="乙"/></sheets></workbook>',
    ),
    'xl/worksheets/sheet1.xml': sheet('A'),
    'xl/worksheets/sheet2.xml': sheet('B'),
  })
  const docs = await read('答案.xlsx', workbook)
  assert.equal(docs.length, 2)
  assert.deepEqual(
    docs.map((d) => matchKey(d, questions).rows[0].answer),
    ['A', 'B'],
  )
  const row = (...cells) =>
    '<w:tr>' +
    cells.map((cell) => '<w:tc><w:p><w:r><w:t>' + cell + '</w:t></w:r></w:p></w:tc>').join('') +
    '</w:tr>'
  const word = zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="word"><w:tbl>' +
        row('题号', '答案') +
        row(2, 'AC') +
        '</w:tbl></w:document>',
    ),
  })
  const [doc] = await read('答案.docx', word)
  assert.equal(matchKey(doc, questions).rows[0].answer, 'A,C')
})
test('图片识题 · 格式限制和中英文间距清理，识别后仍可走试卷预览', async () => {
  assert.throws(() => checkPictures([{ name: 'a.jpg' }, { name: 'b.pdf' }]), /一份/)
  assert.throws(() => checkPictures([{ name: 'a.jpeg', size: 41 * 1024 * 1024 }]), /40 MB/)
  checkPictures([{ name: 'A.JPG' }, { name: 'b.WebP' }])
  const text = cleanOcr('1。单 选 题 输 入 设 备\nA、键 盘\nB．USB cable\n答 案 : A')
  const [q] = (await scan({ path: 'a.png', text })).questions
  assert.deepEqual(q.options, ['键盘', 'USB cable'])
  assert.equal(q.answer, 'A')
})
