import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { db, saveScans, snapshot } from '../web/db.ts'
import { scan } from '../web/parse.ts'

test(
  '打包页面 · 修正旧题、沉浸改答与交卷、整卷浏览、跨卷 AI 文件往返和补漏',
  { skip: !existsSync('dist/index.html') },
  async (t) => {
    const a = await scan({
      path: '计原/02.txt',
      text: 'Chapter02\n1.单选题 (4分)\nALU的核心部件是(C)。\nA. 移位器\nB. 加法器\nC. 多路选择器\nD. 寄存器\n正确答案：B\n2.填空题 (1分)\n3×3=____\n正确答案：9\n3.判断题 (1分)\n请判断\n4.多选题 (1分)\n多个选择\nA. 选项甲\nB. 选项乙\n正确答案：A,B',
    })
    const b = await scan({
      path: 'Java/01.txt',
      text: 'Java 章节\n1.判断题 (1分)\nJava 类有构造器\n正确答案：正确',
    })
    await saveScans([a, b])
    const html = readFileSync('dist/index.html', 'utf8')
    const { window } = new JSDOM(html, { url: 'http://127.0.0.1:5186/' })
    t.after(() => {
      window.close()
      db.close()
    })
    window.scrollTo = () => {}
    window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    window.HTMLDialogElement.prototype.close = function () {
      this.open = false
    }
    for (const key of [
      'window',
      'document',
      'Document',
      'ShadowRoot',
      'Element',
      'SVGElement',
      'HTMLElement',
      'HTMLInputElement',
      'MutationObserver',
      'Node',
    ])
      globalThis[key] = window[key]
    const $ = (s) => document.querySelector(s)
    const all = (s) => Array.from(document.querySelectorAll(s))
    const tick = () => new Promise((resolve) => setTimeout(resolve, 16))
    async function until(f) {
      for (let i = 0; i < 120; i++) {
        if (f()) return
        await tick()
      }
      assert.fail(String(f) + ' ' + document.body.textContent.slice(0, 650))
    }
    async function click(text, scope = 'body') {
      const btn = () => all(scope + ' button').find((b) => b.textContent.trim() === text && !b.disabled)
      await Promise.resolve()
      await until(btn)
      btn().click()
      await tick()
    }
    async function change(selector, value) {
      const field = $(selector)
      assert.ok(field, selector)
      field.value = value
      field.dispatchEvent(
        new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
      )
      await tick()
    }
    const src = html.match(/src="\.\/assets\/(index-.*?\.js)"/)[1]
    await import('../dist/assets/' + src)
    await until(() => $('.paper'))
    await change('[aria-label="搜索试卷"]', 'Chapter02')
    await click('待修正')
    await change('[aria-label="题干"]', 'ALU的核心部件是()。')
    assert.ok(!$('.review-fields').textContent.includes('原题括号内含字母'))
    await click('保存题目')
    await until(() => $('.review-footer.success'))
    await click('返回题库')
    assert.equal($('.paper .detail-link').textContent.trim(), '查看详情')
    assert.equal((await db.questions.get(a.questions[0].id)).note, '')
    await click('显示原考情况')
    await click('刷题模式')
    $('.modes button:last-child').click()
    await tick()
    await change('[aria-label="整卷限时"]', '5')
    await click('进入练习')
    await until(() => $('.options'))
    assert.doesNotMatch($('main').textContent, /原考|本机作答记录|参考答案|原题括号内含字母/)
    all('.option')[0].click()
    await until(() => $('.numbers .filled'))
    await click('下一题')
    await change('[aria-label="填写答案"]', '8')
    await click('下一题')
    all('.option')[1].click()
    await click('存疑')
    await click('返回题库')
    await click('暂停考试')
    const paused = (await snapshot()).session
    assert.equal(paused.deadline, undefined)
    assert.ok(paused.remainingMs > 0 && paused.remainingMs <= 300000)
    assert.equal(await db.attempts.count(), 0)
    assert.deepEqual((await snapshot()).session.drafts, ['A', '8', '错误', ''])
    await click('练习记录')
    await click('继续练习')
    await until(() => $('.option.selected'))
    const resumed = (await snapshot()).session
    assert.equal(resumed.remainingMs, undefined)
    assert.ok(resumed.deadline >= paused.updated + paused.remainingMs)
    assert.match($('.option.selected').textContent, /错误/)
    await click('上一题')
    assert.equal($('[aria-label="填写答案"]').value, '8')
    await change('[aria-label="填写答案"]', '9')
    await click('上一题')
    all('.option')[1].click()
    await click('交卷')
    assert.match($('dialog[open]').textContent, /已答 3 题，未答 1 题，标记存疑 1 题/)
    await click('返回检查')
    assert.equal(await db.attempts.count(), 0)
    await click('交卷')
    await click('确认交卷')
    await until(() => $('.exam-result'))
    assert.deepEqual(
      all('.exam-result .report b').map((el) => el.textContent),
      ['100%', '2', '0', '1', '1'],
    )
    assert.equal(all('.reading-list .result').length, 4)
    assert.equal(await db.attempts.count(), 3)
    await change('[aria-label="筛选题目"]', '待核对')
    assert.equal(all('.reading-list article').length, 1)
    assert.match($('.reading-list').textContent, /请判断/)
    await click('完成练习')
    await click('复习概览')
    assert.equal($('dialog[open] .report b').textContent, '3')
    await click('只练未做题')
    assert.equal($('.modes button:last-child').getAttribute('aria-pressed'), 'true')
    $('dialog[open] .close').click()
    await tick()
    await change('[aria-label="搜索试卷"]', 'Chapter02')
    await click('阅读模式')
    await until(() => $('.reading-list'))
    await change('[aria-label="卷内搜索"]', '选项乙')
    assert.equal(all('.reading-list article').length, 1)
    await click('全部展开')
    assert.match($('.reading-list').textContent, /参考答案 A,B/)
    await click('完成浏览')
    assert.equal(await db.attempts.count(), 3)

    await click('答案与解析')
    await click('答案文件')
    const keyFile = $('[aria-label="读取答案文件"]')
    Object.defineProperty(keyFile, 'files', {
      value: [new File(['题号,答案,解析\n1,A,冲突项\n3,正确,仅供匹配测试'], '期末答案.csv')],
    })
    keyFile.dispatchEvent(new window.Event('change', { bubbles: true }))
    await until(() => $('.key-file .notice')?.textContent.includes('匹配到 1 题'))
    assert.match($('.key-issues').textContent, /冲突/)
    assert.equal($('.review input').checked, false)
    await click('全选匹配项')
    assert.equal($('.review input').checked, true)
    assert.equal((await db.questions.get(a.questions[2].id)).answer, '')
    await click('批量 AI 处理')
    await until(() => $('.batch-ai'))
    assert.match($('.scope-total').textContent, /2 套 · 5 题/)
    const downloads = []
    window.HTMLAnchorElement.prototype.click = function () {
      downloads.push(this.download)
    }
    await change('[aria-label="导出方式"]', '按卷导出')
    await click('下载 ZIP · 2 份任务')
    assert.match(downloads[0], /\.zip$/)
    const fileInput = $('[aria-label="批量读取 JSON"]')
    Object.defineProperty(fileInput, 'files', {
      value: [
        {
          name: '计原.json',
          text: async () =>
            JSON.stringify([
              { id: a.questions[0].id, explanation: '运算原理' },
              { id: a.questions[2].id, answer: '正确', explanation: '判断理由' },
            ]),
        },
        {
          name: 'java.json',
          text: async () => JSON.stringify([{ id: b.questions[0].id, explanation: '参考答案存在疑点' }]),
        },
      ],
    })
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }))
    await tick()
    await change(
      '[aria-label="粘贴批量 JSON"]',
      JSON.stringify([{ id: a.questions[1].id, answer: '8', explanation: '不能覆盖' }]),
    )
    await click('预览匹配结果')
    assert.deepEqual(
      all('.batch-ai .report b').map((el) => el.textContent),
      ['3', '1', '1', '0'],
    )
    await click('只导出漏题 · 1 题')
    assert.match(downloads[1], /1题\.md$/)
    await click('勾选全部无提示项')
    assert.equal(all('.batch-ai .review input:checked').length, 2)
    await click('核对并保存 2 题')
    await until(() => $('.scope-total').textContent.includes('3 题待补充'))
    assert.equal((await db.questions.get(a.questions[0].id)).explanation, '运算原理')
    assert.equal((await db.questions.get(a.questions[1].id)).answer, '9')
    assert.equal((await db.questions.get(a.questions[2].id)).answer, '正确')
    assert.equal((await db.questions.get(b.questions[0].id)).explanation, '')
    assert.equal(all('.batch-ai .review').length, 1)
    assert.ok($('.batch-ai .review .warning'))
    await click('我的题库')
    await click('目录')
    for (let i = 0; i < 2; i++) {
      await change('[aria-label="搜索试卷"]', 'Java')
      await click('刷题模式')
      await click('进入练习')
      await click('错误', '.options')
      await click('提交答题卡')
      await click('确认交卷')
      await until(() => $('.exam-result'))
      assert.equal($('.exam-result .report b').textContent, '0%')
      await click('只看错题')
      assert.equal(all('.read-line.miss').length, 1)
      await click('完成练习')
    }
    await click('错题本')
    await click('反复答错')
    assert.match($('.heading').textContent, /1 套 · 1 题/)
    assert.ok($('.directory-links'))
    await click('练习全部 1 题')
    $('.modes button:first-child').click()
    await click('进入练习')
    await click('正确', '.options')
    await click('提交答案')
    await until(() => $('.result'))
    await click('查看小结')
    await click('完成练习')
    await click('错题本')
    await click('反复答错')
    assert.equal(all('.paper').length, 0)
    await click('已订正')
    assert.match($('.heading').textContent, /1 套 · 1 题/)
    assert.equal($('.paper-name h3').textContent, 'Java 章节')
    await click('我的题库')
    await click('导入试卷')
    await click('图片识题')
    assert.ok($('.ocr-panel input').accept.includes('.pdf'))
    assert.ok($('.ocr-panel input').multiple)
    $('dialog .close').click()
    await tick()
    await change('[aria-label="搜索试卷"]', 'Java')
    await click('管理')
    await click('批量删除')
    assert.equal(all('dialog .batch-row').length, 1)
    assert.ok($('dialog .remove-step').disabled)
    $('dialog .batch-tools input').click()
    await click('删除所选 1 套')
    assert.equal(await db.papers.count(), 2)
    await click('返回选择')
    assert.ok($('dialog .batch-row input').checked)
    await click('删除所选 1 套')
    await click('确认删除 1 套')
    await until(() => !$('dialog').open && all('.paper').length === 1)
    assert.equal((await db.papers.toArray())[0].id, a.paper.id)
    await click('答案与解析')
    await click('答案文件')
    const explanationFile = $('[aria-label="读取答案文件"]')
    Object.defineProperty(explanationFile, 'files', {
      configurable: true,
      value: [
        new File(
          [
            '4. AC 解析：不能导入错误答案',
            '\n2. 9 解析：不替换已有解析',
            '\n1. B 解析：不替换已有解析',
            '\n3. 错误 解析：冲突',
          ],
          '补充.txt',
        ),
      ],
    })
    explanationFile.dispatchEvent(new window.Event('change', { bubbles: true }))
    await until(() => $('.key-file .notice')?.textContent.includes('匹配到'))
    assert.ok($('.key-issues').textContent.includes('冲突'))
    const validFile = new File(['4. AB 解析：两个选项都满足条件。'], '说明.txt')
    const replacement = $('[aria-label="读取答案文件"]')
    Object.defineProperty(replacement, 'files', { value: [validFile], configurable: true })
    replacement.dispatchEvent(new window.Event('change', { bubbles: true }))
    await until(() => $('.key-file .notice')?.textContent.includes('匹配到 1 题'))
    await click('全选匹配项')
    await click('确认无误，保存 1 条解析')
    await until(() => $('.toast')?.textContent.includes('已补充'))
    const savedQuestion = await db.questions.get(a.questions[3].id)
    assert.equal(savedQuestion.answer, 'A,B')
    assert.equal(savedQuestion.explanation, '两个选项都满足条件。')
    window.localStorage.setItem('unrelated', 'keep')
    window.localStorage.setItem('shiti.aiScope', 'test')
    $('[aria-label="本地数据与备份"]').click()
    await click('清除所有数据')
    assert.ok($('dialog .danger').disabled)
    await change('[aria-label="清除确认"]', '清除')
    await click('取消')
    assert.equal(await db.papers.count(), 1)
    await click('清除所有数据')
    assert.ok($('dialog .danger').disabled)
    await change('[aria-label="清除确认"]', '清除')
    await click('确认清除所有数据')
    await until(() => !$('dialog').open && $('.empty')?.textContent.includes('还没有试卷'))
    assert.equal(window.localStorage.getItem('unrelated'), 'keep')
    assert.equal(window.localStorage.getItem('shiti.aiScope'), null)
    assert.equal(window.localStorage.getItem('shiti.layout'), null)
    assert.deepEqual(
      await Promise.all(db.tables.map((t) => t.count())),
      db.tables.map(() => 0),
    )
  },
)
