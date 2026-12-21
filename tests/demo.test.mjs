import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { detectLayout, layoutScan } from '../web/layout.ts'
import { matchKey } from '../web/answerKey.ts'
import { scan } from '../web/parse.ts'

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

test('新手引导 · PDF 不可用时仍可作答和收藏，体验不写入浏览器题库或偏好', async (t) => {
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
  await import('../dist/assets/' + src)
  await step(1)
  assert.match(find('.demo-guide').textContent, /文字版/)
  click('收起引导')
  await step(0)
  click('展开引导')
  await step(1)
  click('试做第 4 题')
  await step(2)
  assert.match(find('.study').textContent, /第 4 题/)
  find('.option').click()
  await wait(() => find('.study button.primary:not(:disabled)'))
  click('提交答案')
  await step(3)
  click('存疑')
  await step(4)
  click('阅读整卷')
  await step(5)
  click('查看存疑')
  await step(6)
  assert.match(find('.library-heading').textContent, /1 套 · 1 题/)
  assert.deepEqual(await indexedDB.databases(), before)
  assert.equal(window.localStorage.length, 1)
  assert.equal(window.localStorage.getItem('shiti.mode'), 'sheet')
})
