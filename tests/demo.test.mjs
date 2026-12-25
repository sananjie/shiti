import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { detectLayout, layoutScan } from '../web/layout.ts'
import { matchKey } from '../web/answerKey.ts'
import { scan } from '../web/parse.ts'
import { samplePaper } from '../web/sample.ts'
import { fingerprint } from '../web/materials.ts'

const asset = (name) => readFileSync('dist/assets/demo/' + name)
test('示例卷 · 原卷切题与文字卷逐题对应，答案文件匹配整份卷子', async () => {
  const file = new File([asset('paper.pdf')], 'paper.pdf')
  const pdf = layoutScan(file, await detectLayout(file), '示例卷', '示例')
  const txt = await scan({ path: 'quiz.txt', text: asset('quiz.txt').toString() })
  assert.deepEqual(pdf.risk, [])
  assert.equal(pdf.questions.length, 12)
  const shape = (q) => [q.kind, q.points, q.options.length]
  assert.deepEqual(pdf.questions.map(shape), txt.questions.map(shape))
  const match = matchKey({ path: 'key.txt', text: asset('key.txt').toString() }, pdf.questions)
  assert.deepEqual(match.warnings, [])
  const answers = (q) => [q.answer, q.explanation]
  assert.deepEqual(match.rows.map(answers), txt.questions.map(answers))
})

test('示例卷 · PDF 不可用时保留全部题图、原页关联与答案', async (t) => {
  const baseURI = 'https://example.test/shiti/'
  globalThis.document = { baseURI }
  t.after(() => delete globalThis.document)
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.ok(url.startsWith(baseURI + 'assets/demo/'))
    const name = url.split('/').at(-1)
    if (name === 'paper.pdf') return new Response(null, { status: 404 })
    return new Response(asset(name))
  })
  const result = await samplePaper()
  const pages = await Promise.all(result.files.map(async (f) => fingerprint(await f.arrayBuffer())))
  assert.equal(pages.length, 3)
  assert.equal(result.questions.length, 12)
  for (const q of result.questions) {
    assert.equal(q.regions.length, 1)
    assert.equal(q.originalId, pages[q.regions[0].page - 1])
    assert.ok(q.answer && q.explanation)
  }
  assert.equal(result.questions[3].answer, 'A')
})

test('新手引导 · 文字版支持亲手作答、标记、回看和继续', (t) => playTour(t, false))
test('新手引导 · 只点下一步即可看完，体验不写入浏览器题库或偏好', (t) => playTour(t, true))

async function playTour(t, automatic) {
  const html = readFileSync('dist/index.html', 'utf8')
  const { window } = new JSDOM(html, { url: 'https://example.test/shiti/?demo=1&storage=files' })
  t.after(() => window.close())
  window.scrollTo = () => {}
  for (const key of [
    'window',
    'document',
    'Document',
    'DOMParser',
    'ShadowRoot',
    'Element',
    'SVGElement',
    'HTMLElement',
    'HTMLInputElement',
    'MutationObserver',
    'Node',
  ])
    globalThis[key] = window[key]
  window.localStorage.setItem('shiti.mode', 'sheet')
  const before = await indexedDB.databases()
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === 'https://example.test/shiti/assets/demo/quiz.txt') return new Response(asset('quiz.txt'))
    throw Error('PDF offline')
  })
  const find = (s) => document.querySelector(s)
  async function wait(fn) {
    for (let i = 0; i < 160; i++) {
      if (fn()) return
      await new Promise((r) => setTimeout(r, 15))
    }
    assert.fail(document.body.textContent.slice(0, 380))
  }
  const step = (n) => wait(() => find('.demo-guide')?.dataset.step === String(n))
  const click = (label) =>
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent.trim() === label && !b.disabled)
      .click()
  const src = html.match(/src="\.\/assets\/(index-.*?\.js)"/)[1]
  await import('../dist/assets/' + src + '?automatic=' + automatic)
  await step(1)
  assert.match(find('.tour-card').textContent, /文字版/)
  if (!automatic) {
    click('跳过引导')
    await step(0)
    click('继续引导')
    await step(1)
  }
  click('下一步')
  await step(2)
  assert.match(find('.study').textContent, /第 4 题/)
  if (automatic) click('下一步')
  else find('.option').click()
  await step(3)
  click(automatic ? '下一步' : '提交答案')
  await step(4)
  assert.match(find('.study .result').textContent, /回答正确/)
  click('下一步')
  await step(5)
  click(automatic ? '下一步' : '存疑')
  await step(6)
  click('下一步')
  await step(7)
  if (!automatic) {
    click('上一步')
    await step(6)
    assert.match(find('.study .result').textContent, /回答正确/)
    click('下一步')
    await step(7)
  }
  click('下一步')
  await step(8)
  assert.match(find('.library-heading').textContent, /1 套 · 1 题/)
  click('完成')
  await step(0)
  assert.equal(find('.tour-card'), null)
  assert.deepEqual(await indexedDB.databases(), before)
  assert.equal(window.localStorage.length, 1)
  assert.equal(window.localStorage.getItem('shiti.mode'), 'sheet')
}
