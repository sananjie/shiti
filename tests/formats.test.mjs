import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { strToU8, zipSync } from 'fflate'
import { readSelection, readFolder, readSources } from '../web/folders.ts'
import { droppedSources } from '../web/drop.ts'
import { scan, scanBatch } from '../web/parse.ts'
import { newDraft } from '../web/review.ts'
import { exampleCsv } from '../web/table.ts'

globalThis.DOMParser = new JSDOM().window.DOMParser
const doc = (name, entries) =>
  new File(
    [zipSync(Object.fromEntries(Object.entries(entries).map(([part, text]) => [part, strToU8(text)])))],
    name,
  )
const read = async (...files) => scanBatch(await readSelection(files), [])
test('普通试卷 · 按分节和题号识别，保留原文并区分行内选项、答案与解析', async () => {
  const text = [
    '# 期中测试',
    '一、单项选择题（每题 2 分）',
    '1、计算机的核心部件是？ A. CPU　B. 内存',
    '【答案】A 【解析】中央处理器。',
    '二、多项选择题',
    '**2.** 选择偶数',
    '- A. 2',
    '- B. 1',
    '- C. 4',
    '**正确答案：**A、C',
    '第3题 [判断题] 0 是偶数。 答案：对',
    '4) （填空题）1+2=____',
    '参考答案：3',
  ].join('\n')
  const [s] = await read(new File([text], '期中.MD'))
  assert.equal(s.paper.title, '期中')
  assert.deepEqual(
    s.questions.map((q) => q.answer),
    ['A', 'A,C', '正确', '3'],
  )
  assert.equal(s.questions[0].stem, '计算机的核心部件是？')
  assert.deepEqual(s.questions[0].options, ['CPU', '内存'])
  assert.equal(s.questions[0].explanation, '中央处理器。')
  assert.match(s.questions[1].raw, /\*\*2\.\*\*/)
})
test('没有题型时按选项和答案推断，不擅自补答案，无法判断的题可人工补录', async () => {
  const s = await scan({
    path: '网络/随堂测试.txt',
    text: '1. 多久？ A. 一天 B. 两天\n2. 问题没有充足信息。\n3. 选择偶数 A. 2 B. 4 答案：AB',
  })
  assert.equal(s.failed, 1)
  assert.equal(s.questions[0].answer, '')
  assert.ok(s.questions[0].note.includes('推断'))
  assert.equal(s.questions[1].kind, '多选题')
  assert.equal(s.paper.title, '随堂测试')
  assert.equal(newDraft(s.paper, s.questions, s.paper.pending[0]).stem, '问题没有充足信息。')
})
test('DOCX · 跨格式文字、段落、自动编号、图片提示', async () => {
  const auto = (id, v) =>
    '<w:p><w:pPr><w:numPr><w:numId w:val="' +
    id +
    '"/></w:numPr></w:pPr><w:r><w:t>' +
    v +
    '</w:t></w:r></w:p>'
  const fmt = (id, v) =>
    '<w:abstractNum w:abstractNumId="' +
    id +
    '"><w:lvl w:ilvl="0"><w:numFmt w:val="' +
    v +
    '"/></w:lvl></w:abstractNum><w:num w:numId="' +
    id +
    '"><w:abstractNumId w:val="' +
    id +
    '"/></w:num>'
  const [s] = await read(
    doc('讲义.docx', {
      'word/document.xml':
        '<w:document xmlns:w="word"><w:body><w:p><w:r><w:t>例</w:t></w:r><w:r><w:t>题</w:t></w:r></w:p>' +
        auto(1, '单选题 (2分) 地球是什么？') +
        auto(2, '行星') +
        auto(2, '恒星') +
        '<w:p><w:r><w:t>答案：A</w:t><w:drawing/></w:r></w:p></w:body></w:document>',
      'word/numbering.xml':
        '<w:numbering xmlns:w="word">' + fmt(1, 'decimal') + fmt(2, 'upperLetter') + '</w:numbering>',
    }),
  )
  assert.equal(s.paper.title, '讲义')
  assert.equal(s.questions[0].points, 2)
  assert.equal(s.questions[0].answer, 'A')
  assert.deepEqual(s.questions[0].options, ['行星', '恒星'])
  assert.match(s.warnings[0], /图片/)
})
test('DOCX · 题干和选项保留内嵌图片，文件名优先于装订栏', async () => {
  const [s] = await read(
    doc('期末.数学.docx', {
      'word/document.xml':
        '<w:document xmlns:w="word" xmlns:a="drawing" xmlns:r="relationships" xmlns:v="vml"><w:body>' +
        '<w:p><w:t>学号：____ 装订线</w:t></w:p>' +
        '<w:p><w:t>1.单选题 如图</w:t><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:p>' +
        '<w:p><w:t>A. </w:t><v:imagedata r:id="rId1"/></w:p>' +
        '<w:p><w:t>B. </w:t><a:blip r:embed="rId2"/></w:p></w:body></w:document>',
      'word/_rels/document.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="media/image1.png"/>' +
        '<Relationship Id="rId2" TargetMode="External" Target="https://example.test/blocked.png"/></Relationships>',
      'word/media/image1.png': 'image bytes',
    }),
  )
  assert.equal(s.paper.title, '期末.数学')
  assert.equal(s.questions[0].stem, '如图〔图1〕')
  assert.deepEqual(s.questions[0].options, ['〔图1〕', '〔图片未读取〕'])
  assert.match(s.questions[0].figures['〔图1〕'].src, /^data:image\/png;base64,/)
  assert.match(s.warnings.join(''), /无法按原样显示/)
})
test('PPTX · 数字页序、跨页选项与图片页提示', async () => {
  const slide = (...lines) =>
    '<sld xmlns:a="presentation">' +
    lines.map((v) => '<a:p><a:r><a:t>' + v + '</a:t></a:r></a:p>').join('') +
    '</sld>'
  const [s] = await read(
    doc('课堂.pptx', {
      'ppt/slides/slide10.xml': slide('B. 3', '答案：A'),
      'ppt/slides/slide2.xml': slide('1. 单选题 1+1=?', 'A. 2'),
      'ppt/slides/slide1.xml': slide(),
    }),
  )
  assert.deepEqual(s.questions[0].options, ['2', '3'])
  assert.match(s.warnings.join(''), /第 1 页/)
})
test('CSV · 模板往返、逗号、换行、空列、异常行和题表查重', async () => {
  const csv =
    '题号,题型,题干,选项A,选项B,选项C,正确答案,解析\n1,单选,"x,y",1,2,,A,"第一行\n第二行"\n2,多选,缺少B,1,,3,AC,'
  const [template, first, second] = await read(
    new File([exampleCsv], '模板.csv'),
    new File([csv], '校验.csv'),
    new File([csv], '副本.CSV'),
  )
  assert.deepEqual(
    template.questions.map((q) => q.answer),
    ['B', 'A,C', '正确', '6'],
  )
  assert.equal(first.questions[0].stem, 'x,y')
  assert.equal(first.questions[0].explanation, '第一行\n第二行')
  assert.equal(first.failed, 1)
  assert.match(first.paper.pending[0].raw, /缺少B/)
  assert.match(second.skipped, /重复/)
})
test('XLSX · 工作簿顺序、共享字符串、内联文字、稀疏列及隐藏工作表', async () => {
  const sheet = (v) =>
    '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>答案</t></is></c></row><row><c r="A2" t="inlineStr"><is><t>1+' +
    v +
    '=____</t></is></c><c r="C2"><v>' +
    (v + 1) +
    '</v></c></row></sheetData></worksheet>'
  const items = await read(
    doc('数学.xlsx', {
      'xl/workbook.xml':
        '<workbook xmlns:r="rel"><sheets><sheet name="前" r:id="rId7"/><sheet name="隐藏" state="hidden"/><sheet name="后" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId7" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId2" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>题干</t></si></sst>',
      'xl/worksheets/sheet2.xml': sheet(2),
      'xl/worksheets/sheet1.xml': sheet(4),
    }),
  )
  assert.deepEqual(
    items.map((s) => s.paper.title),
    ['数学 · 前', '数学 · 后'],
  )
  assert.deepEqual(
    items.map((s) => s.questions[0].answer),
    ['3', '5'],
  )
})
// A small valid PDF with a selectable text layer and an optional empty page.
function pdf(lines) {
  const stream =
    'BT /F1 12 Tf 45 700 Td 18 TL ' + lines.map((l) => '(' + l + ') Tj T*').join(' ') + ' ET'
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  ]
  let raw = '%PDF-1.4\n',
    xref = 'xref\n0 7\n0000000000 65535 f \n'
  for (const [i, s] of parts.entries()) {
    xref += String(raw.length).padStart(10, '0') + ' 00000 n \n'
    raw += i + 1 + ' 0 obj\n' + s + '\nendobj\n'
  }
  return raw + xref + 'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' + raw.length + '\n%%EOF\n'
}
test('PDF · 实际读取文字层、空页提示和扫描件说明', async () => {
  const [paper, empty] = await read(
    new File([pdf(['Quiz', '1. What is 1+1?', 'A. 2', 'B. 4'])], 'class.pdf'),
    new File([pdf([])], 'scan.pdf'),
  )
  assert.equal(paper.paper.title, 'class', paper.skipped)
  assert.deepEqual(paper.questions[0].options, ['2', '4'])
  assert.match(paper.warnings.join(''), /第 2 页/)
  assert.match(empty.skipped, /OCR/)
})
test('混合拖放 · 只对图片和纯扫描 PDF 调用识别，保留普通 PDF、损坏文件及后续文档', async () => {
  const files = [
    new File([pdf(['Example', '1. What is 1+1?', 'A. 2', 'B. 4'])], 'Quiz.pdf'),
    new File([pdf([])], 'scan.pdf'),
    new File(['photo'], 'photo.JPG'),
    new File(['broken'], 'broken.webp'),
    new File(['1. 判断题 春天是一年中的第一个季节。'], '文档.md'),
    new File(['test'], '视频.mp4'),
  ]
  const calls = []
  const inputs = await readSources(
    await droppedSources({ files }),
    () => {},
    async (file) => {
      calls.push(file.name)
      if (file.name === 'broken.webp') throw Error('损坏的图片')
      return { text: '1. 判断题 来自' + file.name, empty: [] }
    },
  )
  assert.deepEqual(calls, ['scan.pdf', 'photo.JPG', 'broken.webp'])
  assert.deepEqual(
    inputs.filter((item) => item.ocr === 'recognized').map((i) => i.path),
    ['scan.pdf', 'photo.JPG'],
  )
  const papers = await scanBatch(inputs, [])
  assert.equal(papers.filter((p) => !p.skipped).length, 4)
  assert.match(papers[3].skipped, /损坏/)
  assert.match(papers[5].skipped, /暂不支持/)
})
test('混合导入 · 单文件异常互不阻塞，空文件不会误判为重复', async () => {
  const inputs = await readSources([
    { path: '坏文件.docx', open: async () => new File(['not a docx'], 'x') },
    { path: '坏文件.xlsx', open: async () => new File(['no'], 'x') },
    { path: '卷子.txt', text: '1. 判断题 地球是行星。' },
  ])
  const items = await scanBatch(inputs, [])
  assert.equal(items.filter((s) => s.unreadable).length, 2)
  assert.ok(items.slice(0, 2).every((s) => !s.skipped.includes('重复')))
  assert.equal(items[2].questions.length, 1)
  const files = await readFolder({
    name: '数学',
    async *values() {
      for (const name of ['~$锁.docx', '试题.csv', '试题.md', '自拍.png'])
        yield {
          name,
          kind: 'file',
          getFile: async () => new File([name.endsWith('csv') ? exampleCsv : '1.判断题 正确。'], name),
        }
    },
  })
  assert.deepEqual(
    files.map((s) => s.path),
    ['数学/试题.csv', '数学/试题.md'],
  )
  assert.ok((await scanBatch(files, [])).every((s) => s.paper.subject === '数学'))
})

test('雨课堂兼容 · 识别原考成绩，保留代码中的标记和原始选项顺序', async () => {
  const text =
    'Java 模拟卷\n1 / 1 题\n1.单选题 (4分)\n以下哪句会输出 B？\nA\nprint("A. B.");\nB\nprint("B");\n本题得分：0 分\n正确答案：B'
  const s = await scan({ path: 'java复习卷子/exam.txt', text })
  assert.equal(s.questions.length, 1)
  assert.equal(s.questions[0].history, '答错')
  assert.equal(s.questions[0].answer, 'B')
  assert.equal(s.questions[0].options[0], 'print("A. B.");')
  assert.equal(s.paper.subject, 'Java')
})
test('普通文档 · 换行的题型、紧贴的选项、重复题号留待补录', async () => {
  const s = await scan({
    path: '期末.pdf',
    text: '1.\n单选题\n哪个季节最热？\nA.冬季B.夏季C.秋季\n答案：B\n1.判断题 这是重复的题号',
  })
  assert.deepEqual(s.questions[0].options, ['冬季', '夏季', '秋季'])
  assert.equal(s.failed, 1)
  assert.equal(s.paper.pending[0].reason, '题号重复')
})
