import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const htmlPath = './dist/index.html'
test(
  'Vue 打包页面 · 导入、练习、续练、收藏、历史错题、补答案与本地数据',
  { skip: !existsSync(htmlPath) },
  async () => {
    const html = readFileSync(htmlPath, 'utf8')
    const dir = './计算复习资料/'
    const files = existsSync(dir)
      ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.txt'))
      : []
    const real = files.length === 23
    const { window } = new JSDOM(
      real ? html.replace('</head>', '<meta name="shiti-folder" content="23"></head>') : html,
      { url: 'http://127.0.0.1:5186/' },
    )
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
      'Event',
    ])
      globalThis[key] = window[key]
    const $ = (s) => window.document.querySelector(s)
    const txt = () => $('#app').textContent
    const richReply = (item) =>
      JSON.stringify([item], null, 2).replace(/^  /gm, '&#x20; ').replace(/\n/g, '\\\n')
    const btn = (name, scope = 'body') =>
      Array.from(document.querySelectorAll(scope + ' button')).find((b) => b.textContent.trim() === name)
    const tick = () => new Promise((resolve) => setTimeout(resolve, 15))
    async function until(f) {
      for (let i = 0; i < 150; i++) {
        if (f()) return
        await tick()
      }
      assert.fail('页面未达到期望状态 ' + f.toString() + ' ' + txt().slice(0, 500))
    }
    async function click(name, scope = 'body') {
      await until(() => btn(name, scope) && !btn(name, scope).disabled)
      btn(name, scope).click()
      await tick()
    }
    async function type(selector, text) {
      const el = $(selector)
      assert.ok(el, selector)
      el.value = text
      el.dispatchEvent(new window.Event('input', { bubbles: true }))
      await tick()
    }
    const src = html.match(/src="\.\/assets\/(index-.*?\.js)"/)[1]
    await import('../dist/assets/' + src)
    await until(() => txt().includes('还没有试卷'))
    $('.palette').click()
    await tick()
    const chooseTheme = async (name) => {
      Array.from(document.querySelectorAll('.theme-list button'))
        .find((b) => b.textContent.includes(name))
        .click()
      await tick()
    }
    await chooseTheme('极简黑白')
    await click('阅读与刷题')
    await chooseTheme('黄纸护眼')
    await click('完成', 'dialog')
    assert.equal(document.documentElement.dataset.palette, '极简黑白')
    await click('导入试卷')
    await click('粘贴文本')
    await type(
      'dialog textarea',
      '基础测试\n用时: 00:00:42\n1 /2题\n1\n2\n未答\n1.单选题 (1分)\n1+1=？\nA. 1\nB. 2\n本题得分：0 分\n正确答案：B\n2.单选题 (1分)\n1+2=？\nA. 3\nB. 4\n本题得分：0 分',
    )
    await click('识别试题')
    await click('确认导入 2 题')
    await until(() => !$('dialog').open && $('.views button'))
    assert.deepEqual(
      Array.from(document.querySelectorAll('.views button'), (b) => b.textContent.trim()),
      ['目录', '列表', '卡片'],
    )
    await click('卡片')
    assert.ok($('.tiles select.course-menu'))
    await click('列表')
    await click('刷题模式')
    assert.equal($('.modes button').getAttribute('aria-pressed'), 'true')
    await click('进入练习')
    await until(() => document.documentElement.dataset.palette === '黄纸护眼')
    assert.equal(txt().includes('原考 · 答错'), false)
    await click('显示原考')
    assert.ok(txt().includes('原考 · 答错'))
    await click('隐藏原考')
    await click('收藏')
    await click('存疑')
    document.querySelectorAll('.option')[1].click()
    await click('提交答案')
    await until(() => txt().includes('回答正确'))
    await click('下一题')
    await click('返回题库')
    assert.equal(document.documentElement.dataset.palette, '极简黑白')
    await click('随机练习')
    await click('开始随机练习 · 2 题')
    await click('返回题库')
    await click('练习记录')
    assert.ok(btn('进行中 (2)'))
    assert.equal(document.querySelectorAll('.saved-runs article').length, 2)
    await click('按卷', 'dialog')
    assert.equal(document.querySelectorAll('.saved-runs article').length, 1)
    assert.match($('.saved-runs').textContent, /已提交 1 题/)
    await click('继续练习', '.saved-runs')
    assert.ok(txt().includes('1+2=？'))
    document.querySelectorAll('.option')[0].click()
    await click('记录作答')
    await until(() => txt().includes('暂时无法判分'))
    await click('查看小结')
    await click('完成练习')
    await click('阅读模式')
    await click('返回题库')
    await click('练习记录')
    await until(() => btn('进行中 (2)'))
    assert.match($('.saved-runs').textContent, /随机练习/)
    const pickAll = () => $('[aria-label="全选当前练习记录"]').click()
    await click('随机', 'dialog')
    pickAll()
    await click('结束所选（1）', 'dialog')
    await click('取消', 'dialog')
    await click('全部', 'dialog')
    assert.ok(btn('结束所选', 'dialog').disabled)
    pickAll()
    await click('结束所选（2）', 'dialog')
    await click('确认结束 2 轮', 'dialog')
    await until(() => btn('进行中 (0)'))
    assert.ok(btn('学习存档 (1)'))
    $('dialog .close').click()
    await click('收藏与存疑')
    assert.ok(txt().includes('1 套 · 1 题'))
    await click('标记存疑')
    assert.ok(txt().includes('1 套 · 1 题'))
    await click('错题本')
    assert.doesNotMatch(txt(), /原考试错题/)
    assert.ok(txt().includes('0 套 · 0 题'))
    await click('答案与解析')
    assert.doesNotMatch(txt(), /我的笔记|新笔记/)
    await click('资料库', 'main')
    assert.ok($('[aria-label="搜索资料库"]'))
    await click('答案与解析')
    const qid = JSON.parse($('textarea').value.split('\n').slice(4).join('\n'))[0].id
    await type(
      'main textarea:not([readonly])',
      richReply({ id: qid, answer: 'A', explanation: 'String s = "abc"' }),
    )
    await click('预览匹配结果')
    assert.match($('.review').textContent, /String s = "abc"/)
    assert.ok(txt().includes('已清理复制'))
    assert.ok(btn('确认无误，保存 0 条答案').disabled)
    await click('全选匹配项')
    assert.ok($('.review input').checked)
    await click('取消全选')
    assert.ok(!$('.review input').checked)
    await click('按题号录入')
    await type('main textarea', '2. A')
    await click('预览匹配结果')
    await click('确认无误，保存 1 条答案')
    await until(() => txt().includes('题库中的题目都有答案了'))
    await click('去补解析')
    assert.ok(txt().includes('补解析 · 2'))
    await click('AI 辅助')
    const ids = JSON.parse($('[aria-label="提示词"]').value.split('\n').slice(4).join('\n'))
    const reply = JSON.stringify([
      { id: ids[0].id, explanation: '测试解析第一题' },
      { id: ids[1].id, explanation: '参考答案存在疑点' },
    ])
    const jsonInput = $('main input[accept=".json"]')
    Object.defineProperty(jsonInput, 'files', { value: [new File([reply], 'reply.json')] })
    jsonInput.dispatchEvent(new window.Event('change', { bubbles: true }))
    await until(() => $('main textarea:not([readonly])').value === reply)
    await click('预览匹配结果')
    await click('全选无提示项')
    assert.deepEqual(
      Array.from(document.querySelectorAll('.review input'), (el) => el.checked),
      [true, false],
    )
    await click('确认无误，保存 1 条解析')
    await until(() => txt().includes('补解析 · 1'))
    assert.equal(document.querySelectorAll('.review').length, 1)
    assert.match($('.review').textContent, /参考答案存在疑点/)
    await click('我的题库')
    await click('阅读模式')
    assert.ok(!txt().includes('测试解析第一题'))
    await click('查看答案')
    assert.ok(txt().includes('参考答案 B'))
    assert.ok(txt().includes('测试解析第一题'))
    assert.equal(document.querySelectorAll('.reading-list article').length, 2)
    await click('全部展开')
    assert.ok(txt().includes('参考答案 A'))
    await click('添加解析', '[data-pos="1"]')
    await type('[aria-label="本题解析"]', '第二题解析正文')
    await click('保存解析')
    await until(() => txt().includes('第二题解析正文'))
    await click('写批注')
    await click('文字', '.notepad')
    await type('.notepad textarea', '回看时补一条草稿')
    await click('管理与导入存档')
    await until(() => btn('学习存档 (2)'))
    const archiveAll = () => $('[aria-label="全选当前学习存档"]')
    archiveAll().click()
    await click('结束并删除（2）', 'dialog')
    await type('dialog input[type=search]', '没有匹配的卷子')
    assert.ok(archiveAll().disabled && !archiveAll().checked)
    assert.ok(!btn('确认结束并删除 2 份', 'dialog'))
    await type('dialog input[type=search]', '')
    $('dialog .close').click()
    await click('完成浏览')
    await click('练习记录')
    await click('学习存档 (2)', 'dialog')
    archiveAll().click()
    await click('删除所选（2）', 'dialog')
    await click('确认删除 2 份', 'dialog')
    await until(() => btn('学习存档 (0)'))
    assert.ok(archiveAll().disabled)
    $('dialog .close').click()
    await click('本地数据')
    assert.equal($('dialog .report div:last-child b').textContent, '2')
    if (real) {
      $('dialog .close').click()
      await tick()
      globalThis.fetch = async (resource) => {
        assert.equal(resource, '/local-materials')
        return {
          ok: true,
          json: async () => files.map((path) => ({ path, text: readFileSync(dir + path, 'utf8') })),
        }
      }
      await click('导入试卷')
      $('.import-subject input[type=checkbox]').click()
      await tick()
      await click('读取本机「计算复习资料」 · 23 个 TXT')
      await until(() => btn('确认导入 466 题'))
      assert.equal(document.querySelectorAll('dialog .batch-row').length, 20)
      const networks = Array.from(document.querySelectorAll('dialog .batch-row')).filter(
        (el) => el.querySelector('.subject-tag').textContent === '计算机网络',
      )
      assert.equal(networks.length, 6)
      assert.ok($('dialog .batch-tools input[type=checkbox]').checked)
      await type('[aria-label="批量指定科目"]', '同一科目')
      assert.ok(btn('分科并导入 20 套'))
      assert.equal(document.querySelectorAll('.subject-tag').length, 20)
      assert.ok(
        Array.from(document.querySelectorAll('.subject-tag')).every(
          (el) => el.textContent === '同一科目',
        ),
      )
      await type('[aria-label="批量指定科目"]', '')
      $('dialog .batch-tools input[type=checkbox]').click()
      await tick()
      for (const el of networks) {
        el.querySelector('input').click()
        await tick()
      }
      await type('[aria-label="批量指定科目"]', '网络分组')
      await click('仅设置这组，继续分科')
      assert.equal(
        Array.from(document.querySelectorAll('.subject-tag')).filter(
          (el) => el.textContent === '网络分组',
        ).length,
        6,
      )
      $('dialog .batch-tools input[type=checkbox]').click()
      await click('确认导入 466 题')
      await until(() => document.querySelectorAll('.paper').length === 12)
      assert.match($('.heading').textContent, /21 套/)
      $('[aria-label="下一页"]').click()
      await tick()
      assert.equal(document.querySelectorAll('.paper').length, 9)
      await click('目录')
      assert.ok($('.directory-links'))
      $('.sort-row button').click()
      await tick()
      assert.equal($('.sort-row button').getAttribute('aria-pressed'), 'true')
      await click('卡片')
      assert.ok($('.grid .paper'))
      await click('列表')
      const menu = $('[aria-label="筛选科目"]')
      menu.value = '网络分组'
      menu.dispatchEvent(new window.Event('change', { bubbles: true }))
      await tick()
      assert.ok(txt().includes('6 套 · 180 题'))
      await click('随机练习')
      assert.match($('dialog').textContent, /已选 6 套 · 共 180 题/)
      await click('清空', 'dialog')
      assert.ok(btn('开始随机练习 · 0 题').disabled)
      for (const [subject, title] of [
        ['Java', 'Chapter12'],
        ['计算机组成原理', 'Chapter02'],
      ]) {
        const expand = $('button[aria-label="选择' + subject + '试卷"]')
        expand.click()
        await tick()
        const paper = Array.from(expand.closest('section').querySelectorAll('.scope-papers label')).find(
          (row) => row.querySelector('span').textContent === title,
        )
        paper.querySelector('input').click()
        await tick()
        assert.ok(expand.closest('section').querySelector('input').indeterminate)
      }
      assert.match($('dialog').textContent, /已选 2 套 · 共 31 题/)
      await type('[aria-label="抽取题数"]', '12')
      await click('开始随机练习 · 12 题')
      await click('返回题库')
      await click('练习记录')
      assert.match($('.saved-runs').textContent, /第 1 \/ 12 题/)
      $('dialog .close').click()
      await click('答案与解析')
      assert.ok(txt().includes('162 题待补充'))
      assert.ok($('textarea').value.includes('explanation'))
      await click('补解析 · 304')
      assert.ok($('textarea').value.includes('已有答案'))
      const items = JSON.parse($('textarea').value.split('\n').slice(4).join('\n'))
      await type(
        'main textarea:not([readonly])',
        richReply({ id: items[0].id, explanation: '经人工核对的解析' }),
      )
      await click('预览匹配结果')
      assert.ok(txt().includes('已清理复制'))
      assert.ok(btn('确认无误，保存 0 条解析').disabled)
      $('.review input[type=checkbox]').click()
      await click('确认无误，保存 1 条解析')
      await until(() => txt().includes('补解析 · 303'))
      await click('我的题库')
      await click('管理')
      await click('批量分科')
      const first = $('dialog .batch-row')
      first.querySelector('input').click()
      await tick()
      await click('暂不分类')
      await until(() => !$('dialog').open)
    }
    if ($('dialog').open) {
      $('dialog .close').click()
      await tick()
    }
    await click('导入试卷')
    await click('粘贴文本')
    await type(
      'dialog textarea',
      '待修卷\n1 /2题\n1.单选题 (1分)\n残题文本\nA. 一\n2.判断题 (1分)\n测试\n正确答案：正确',
    )
    await click('识别试题')
    await click('查看详情', 'dialog')
    assert.ok($('.raw-source').textContent.includes('残题文本'))
    await type('[aria-label="题干"]', '补好的题目')
    await type('[aria-label="选项 B"]', '二')
    await type('[aria-label="参考答案"]', 'B')
    assert.match($('.live-preview').textContent, /补好的题目.*二.*参考答案\s*B/)
    await click('看原文')
    assert.match($('.raw-source pre').textContent, /残题文本/)
    await click('看预览')
    await click('更新预览')
    await until(() => txt().includes('已更新预览'))
    assert.match($('.live-preview').textContent, /补好的题目/)
    assert.ok(btn('返回导入预览', '.review-footer.success'))
    await click('缺答案', 'dialog')
    assert.match($('.no-matches').textContent, /暂无此类题目/)
    await click('查看全部题目')
    assert.match($('.live-preview').textContent, /补好的题目/)
    await click('返回导入预览', 'dialog')
    await click('确认导入 2 题')
    await type('[aria-label="搜索试卷"]', '待修卷')
    await click('查看详情', 'main')
    await type('[aria-label="题干"]', '修正后的题干')
    await click('保存题目')
    await until(() => txt().includes('已保存到本地题库'))
    await click('返回题库', 'dialog')
    await click('阅读模式')
    assert.ok(txt().includes('修正后的题干'))
    await click('查看答案')
    assert.ok(txt().includes('参考答案 B'))
    window.close()
  },
)
