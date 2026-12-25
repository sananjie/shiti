import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { strToU8, zipSync } from 'fflate'
import { readFolder, readSelection, groupLocal } from '../web/folders.ts'
import { droppedSources } from '../web/drop.ts'
import { db } from '../web/db.ts'

const sample = '校验卷\n1.判断题 (1分)\n1 + 2 = 3\n正确答案：正确'
const makeFile = (name, text = sample, path = '') => ({
  name,
  webkitRelativePath: path,
  arrayBuffer: async () => new TextEncoder().encode(text).buffer,
})
const file = (name, text) => ({ name, kind: 'file', getFile: async () => makeFile(name, text) })
const folder = (name, ...children) => ({
  name,
  kind: 'directory',
  async *values() {
    yield* children
  },
})
test('目录递归 · 包括子目录下的 TXT 和大写扩展名，忽略无关文件', async () => {
  const tree = folder('课程', folder('章节', file('练习.TXT')), file('试题.txt'), file('无关.jpg'))
  const texts = await readFolder(tree)
  assert.deepEqual(
    texts.map((i) => i.path),
    ['课程/章节/练习.TXT', '课程/试题.txt'],
  )
  assert.equal(texts[0].text, sample)
  assert.equal(groupLocal(texts).length, 2)
  const input = await readSelection([
    makeFile('浏览器临时名', sample, '课程/实际题目.TXT'),
    makeFile('无关.png', sample, '课程/无关.png'),
  ])
  assert.deepEqual(input, [{ path: '课程/实际题目.TXT', text: sample }])
})

function directoryEntry(name, ...pages) {
  return {
    name,
    isDirectory: true,
    createReader() {
      let i = 0
      return {
        readEntries(resolve) {
          queueMicrotask(() => resolve(pages[i++] || []))
        },
      }
    },
  }
}
function fileEntry(name, body) {
  return {
    isFile: true,
    name,
    file(resolve) {
      resolve(new File([body], name))
    },
  }
}
test('拖入文件夹 · 嵌套目录、多批读取、隐藏文件、访问失败和同批文件', async () => {
  const root = directoryEntry(
    '资料',
    [fileEntry('题一.TXT', sample), fileEntry('~$锁.docx', '')],
    [directoryEntry('Java', [fileEntry('题二.md', sample + '甲'), fileEntry('照片.PNG', '')])],
    [
      {
        isDirectory: true,
        name: '不可读',
        createReader() {
          throw Error('拒绝')
        },
      },
    ],
  )
  let accessible = true
  const items = [
    { kind: 'file', webkitGetAsEntry: () => root },
    { kind: 'string', type: 'text/plain' },
    {
      kind: 'file',
      getAsFileSystemHandle: async () => (accessible ? folder('计网', file('试题.txt')) : null),
    },
    { kind: 'file', getAsFile: () => (accessible ? new File([sample], '散卷.txt') : null) },
  ]
  const promise = droppedSources({ items, files: [] })
  accessible = false
  const sources = await promise
  assert.deepEqual(
    sources.map((s) => s.path),
    [
      '资料/题一.TXT',
      '资料/Java/题二.md',
      '资料/Java/照片.PNG',
      '资料/不可读',
      '计网/试题.txt',
      '散卷.txt',
    ],
  )
  assert.match(sources[3].issue, /权限/)
  assert.equal(await (await sources[1].open()).text(), sample + '甲')
  await assert.rejects(droppedSources({ items: [{ kind: 'string' }], files: [] }), /微信/)
})

test(
  '打包版 · 本机 Java 导入与直接分科、关闭提醒、部分导入、简洁首页',
  { skip: !existsSync('dist/index.html') },
  async (t) => {
    const html = readFileSync('dist/index.html', 'utf8')
    const { window } = new JSDOM(
      html.replace('</head>', '<meta name="shiti-folder" content="23"></head>'),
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
    const $ = (s) => document.querySelector(s)
    const all = (s) => Array.from(document.querySelectorAll(s))
    const tick = () => new Promise((resolve) => setTimeout(resolve, 12))
    async function until(check) {
      for (let i = 0; i < 200; i++) {
        if (check()) return
        await tick()
      }
      assert.fail(String(check) + ' ' + document.body.textContent.slice(0, 400))
    }
    const find = (label) => all('button').find((b) => b.textContent.trim() === label && !b.disabled)
    async function click(label) {
      await until(() => find(label))
      find(label).click()
      await tick()
    }
    const src = html.match(/src="\.\/assets\/(index-.*?\.js)"/)[1]
    await import('../dist/assets/' + src)
    await until(() => $('.library-heading'))
    assert.equal($('.buddy'), null)
    assert.equal($('.hero'), null)
    assert.equal($('dialog').open, false)

    const dir = './计算复习资料/'
    if (
      existsSync(dir) &&
      readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.txt')).length === 23
    ) {
      const items = readdirSync(dir, { recursive: true })
        .filter((f) => f.endsWith('.txt'))
        .map((path) => ({ path, text: readFileSync(dir + path, 'utf8') }))
      globalThis.fetch = async (resource) => {
        assert.equal(resource, '/local-materials')
        return { ok: true, json: async () => items }
      }
      await click('导入试卷')
      await click('选择文件夹')
      await until(() => all('.folder-options button').length === 3)
      const java = all('.folder-options button').find((el) => el.textContent.includes('java复习卷子'))
      assert.ok(java.textContent.includes('10 个 TXT'))
      java.click()
      await until(() => find('确认导入 167 题'))
      assert.equal(all('.batch-row').length, 9)
      const input = $('input[aria-label="批量指定科目"]')
      input.value = 'JAVA'
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
      await click('分科并导入 9 套')
      await until(() => !$('dialog').open && all('.paper').length === 9)
      assert.ok($('.toast').textContent.includes('167 道题'))
      assert.equal(await db.questions.count(), 167)
      assert.equal(await db.papers.where('subject').equals('JAVA').count(), 9)
      assert.ok($('main').textContent.includes('9 套 · 167 题'))
    }
    const prior = await db.papers.count()
    window.showDirectoryPicker = async () =>
      folder('本地', folder('甲', file('1.TXT')), folder('乙', file('2.txt', sample + '乙')))
    await click('导入试卷')
    await click('选择文件夹')
    await click('浏览电脑上的文件夹')
    await until(() => find('确认导入 2 题'))
    assert.deepEqual(
      all('.source-files > div').map((el) => el.textContent),
      ['本地/甲/1.TXT', '本地/乙/2.txt'],
    )
    assert.match($('.import-destination strong').textContent, /未命名一/)
    $('.batch-row input').click()
    await tick()
    await click('用文件夹名「本地」作科目')
    assert.deepEqual(
      all('.subject-tag').map((el) => el.textContent),
      ['未命名一', '本地'],
    )
    const category = $('[aria-label="批量指定科目"]')
    category.value = ''
    category.dispatchEvent(new window.Event('input', { bubbles: true }))
    await tick()
    assert.match($('.import-destination strong').textContent, /未命名一/)
    $('dialog .close').click()
    await tick()
    assert.ok($('.leave-import'))
    assert.equal(await db.papers.count(), prior)
    await click('继续预览')
    await until(() => find('确认导入 1 题'))
    $('dialog').dispatchEvent(new window.Event('cancel', { cancelable: true }))
    await click('导入所选 1 套')
    await until(() => !$('dialog').open)
    assert.equal(await db.papers.count(), prior + 1)
    assert.equal(await db.papers.where('subject').equals('未命名一').count(), 1)
    await click('导入试卷')
    await click('粘贴文本')
    const input = $('dialog textarea')
    input.value = '暂时不导入' + sample
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
    await click('识别试题')
    await until(() => find('确认导入 1 题'))
    $('dialog .close').click()
    await tick()
    await click('放弃导入')
    assert.equal($('dialog').open, false)
    assert.equal(await db.papers.count(), prior + 1)
    await t.test('导入页 · 多选文档和表格、预览坏文件、确认后统一写入', async () => {
      await click('导入试卷')
      const picker = $('input[type=file][accept*=".docx"]')
      assert.ok(picker.accept.includes('.pdf') && picker.accept.includes('.xlsx'))
      const template = decodeURIComponent($('a[download$=".csv"]').href.split(',').slice(1).join(','))
      const doc = zipSync({
        'word/document.xml': strToU8(
          '<w:document xmlns:w="word"><w:p><w:r><w:t>1. 判断题 这是来自 Word 的题。</w:t></w:r></w:p></w:document>',
        ),
      })
      Object.defineProperty(picker, 'files', {
        value: [
          new File([doc], '期末练习.docx'),
          new File(['# 复习提纲\n1. 哪项正确？ A. 1 B. 2 答案：B'], '提纲.md'),
          new File([template], '模板.csv'),
          new File(['not a zip'], '损坏.xlsx'),
        ],
      })
      picker.dispatchEvent(new window.Event('change', { bubbles: true }))
      await until(() => find('确认导入 6 题'))
      assert.match($('.skips').textContent, /损坏\.xlsx/)
      assert.equal($('.skips button'), null)
      assert.equal(all('.batch-row').length, 3)
      assert.equal(await db.papers.count(), prior + 1)
      await click('确认导入 6 题')
      await until(() => !$('dialog').open)
      assert.equal(await db.papers.count(), prior + 4)
      const rows = await db.questions.toArray()
      assert.ok(rows.some((q) => q.stem === '这是来自 Word 的题。'))
      assert.ok(rows.some((q) => q.stem === '哪项正确？' && q.answer === 'B'))
    })
    await t.test('本机服务断开 · 保留 PDF 和处理方式，重试后继续原批次', async (t) => {
      await click('导入试卷')
      const picker = $('input[accept*=".docx"]')
      const large = new File([], '超限.pdf')
      Object.defineProperty(large, 'size', { value: 41 * 1024 * 1024 })
      Object.defineProperty(picker, 'files', { value: [large, new File([sample], '测验.txt')] })
      picker.dispatchEvent(new window.Event('change', { bubbles: true }))
      await until(() => $('.pdf-step'))
      $('.pdf-step input[value="text"]').click()
      const probe = t.mock.method(globalThis, 'fetch', async () => ({ ok: true }))
      probe.mock.mockImplementationOnce(async () => {
        throw new TypeError('Failed to fetch')
      })
      await click('开始提取文字')
      assert.match($('.pdf-step [role=alert]').textContent, /5186.*启动拾题\.cmd/)
      assert.match($('.pdf-step .source-files').textContent, /超限\.pdf.*测验\.txt/)
      assert.equal($('.pdf-step :checked').value, 'text')
      assert.equal($('.skips'), null)
      await click('重试')
      await until(() => find('确认导入 1 题'))
      assert.match($('.skips').textContent, /超限\.pdf.*40 MB/)
      assert.equal(probe.mock.callCount(), 2)
      assert.equal(await db.papers.count(), prior + 4)
      await click('重新选择')
      $('dialog .close').click()
      await until(() => !$('dialog').open)
    })
    await t.test('导入弹窗 · 微信链接提示、拖放高亮、混合分科和预览不写入', async () => {
      await click('导入试卷')
      const picker = $('input[accept*=".docx"]')
      Object.defineProperty(picker, 'files', {
        value: [new File(['example'], '期末.PDF'), new File([sample], '测验.txt')],
      })
      picker.dispatchEvent(new window.Event('change', { bubbles: true }))
      await until(() => $('.pdf-step'))
      assert.match($('.pdf-step').textContent, /检测到 1 份 PDF/)
      assert.match($('.pdf-step .source-files').textContent, /期末.PDF.*测验.txt/)
      assert.equal($('.pdf-step :checked').value, 'cut')
      await click('取消，重新选择')
      assert.equal(await db.papers.count(), prior + 4)
      const drop = $('.drop-zone')
      const dispatch = (type, data) => {
        const event = new window.Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'dataTransfer', { value: data })
        drop.dispatchEvent(event)
        assert.equal(event.defaultPrevented, true)
      }
      dispatch('drop', { items: [{ kind: 'string' }], files: [], types: ['text/plain'] })
      await until(() => $('dialog [role=alert]')?.textContent.includes('微信'))
      const items = [
        {
          kind: 'file',
          webkitGetAsEntry: () =>
            directoryEntry('英语', [fileEntry('月考.txt', '1.判断题 这是一道英语题。')]),
        },
        { kind: 'file', getAsFile: () => new File(['1.判断题 计算机使用二进制。'], '计原.md') },
        { kind: 'file', getAsFile: () => new File(['附件'], '无效格式.zip') },
      ]
      const transfer = { types: ['Files'], items, files: [] }
      dispatch('dragover', transfer)
      await tick()
      assert.ok(drop.classList.contains('dragging'))
      assert.equal(transfer.dropEffect, 'copy')
      dispatch('drop', transfer)
      await until(() => find('确认导入 2 题'))
      assert.deepEqual(
        all('.batch-row .subject-tag').map((x) => x.textContent),
        ['未命名三', '未命名三'],
      )
      assert.match($('.skips').textContent, /无效格式.zip/)
      assert.equal(await db.papers.count(), prior + 4)
      await click('重新选择')
      await until(() => $('.drop-zone'))
      $('dialog .close').click()
      await tick()
    })
    await t.test('试卷列表和目录 · 标题进入详情、展开操作、切换行和排序收起', async () => {
      $('.paper-title').click()
      await until(() => $('.review-panel'))
      await click('返回题库')
      await click('目录')
      const toggles = all('.directory .row-trigger')
      assert.ok(toggles.length > 1)
      toggles[0].click()
      await tick()
      assert.equal(toggles[0].getAttribute('aria-expanded'), 'true')
      toggles[1].click()
      await tick()
      assert.equal(toggles[0].getAttribute('aria-expanded'), 'false')
      assert.equal(toggles[1].getAttribute('aria-expanded'), 'true')
      assert.ok($('.paper.expanded .paper-foot .soft'))
      await click('列表')
      assert.equal($('.paper.expanded'), null)
      await click('目录')
      assert.equal($('.paper.expanded'), null)
      $('.row-trigger').click()
      await tick()
      assert.ok($('.paper.expanded'))
      $('.sort-row button').click()
      await tick()
      assert.equal($('.paper.expanded'), null)
      await click('列表')
    })
    await t.test('混合识题 · 用模拟 OCR 结果核对两张图片，改字并和文档一起预览、确认写入', async (t) => {
      let index = 0
      const oldWorker = globalThis.Worker
      const oldReader = globalThis.FileReader
      t.after(() => {
        globalThis.Worker = oldWorker
        globalThis.FileReader = oldReader
      })
      globalThis.FileReader = window.FileReader
      globalThis.Worker = class {
        postMessage({ workerId, jobId, action }) {
          const data = action === 'recognize' ? { text: '1. 判断题 第' + ++index + '张图。' } : {}
          queueMicrotask(() =>
            this.onmessage({ data: { workerId, jobId, action, status: 'resolve', data } }),
          )
        }
        terminate() {}
      }
      await click('导入试卷')
      const event = new window.Event('drop', { cancelable: true, bubbles: true })
      Object.defineProperty(event, 'dataTransfer', {
        value: {
          types: ['Files'],
          files: [
            new window.File(['photo 1'], '第一张.jpg'),
            new File(['1. 判断题 文档题目。'], '配套.md'),
            new window.File(['photo 2'], '第二张.png'),
          ],
        },
      })
      $('.drop-zone').dispatchEvent(event)
      await until(() => $('.ocr-review select'))
      const area = $('.ocr-review textarea')
      assert.match(area.value, /第1张/)
      $('.ocr-replace summary').click()
      for (const [i, field] of all('.ocr-replace input').entries()) {
        field.value = ['第1张', '第一张'][i]
        field.dispatchEvent(new window.Event('input', { bubbles: true }))
      }
      await click('替换 1 处')
      assert.match(area.value, /第一张/)
      await click('撤销替换')
      assert.match(area.value, /第1张/)
      area.value = '1. 判断题 已核对的第一张图。'
      area.dispatchEvent(new window.Event('input', { bubbles: true }))
      const select = $('.ocr-review select')
      select.selectedIndex = 1
      select.dispatchEvent(new window.Event('change', { bubbles: true }))
      await tick()
      assert.match(area.value, /第2张/)
      $('dialog .close').click()
      await click('继续核对')
      assert.match($('.ocr-review textarea').value, /第2张/)
      await click('预览全部试题')
      await until(() => find('确认导入 3 题'))
      assert.equal(await db.papers.count(), prior + 4)
      await click('确认导入 3 题')
      await until(() => !$('dialog').open)
      assert.equal(await db.papers.count(), prior + 7)
      const stems = (await db.questions.toArray()).map((q) => q.stem)
      assert.ok(stems.includes('已核对的第一张图。'))
      assert.ok(stems.includes('第2张图。'))
      assert.ok(stems.includes('文档题目。'))
    })
    await t.test('原件阅读 · 两张图按需翻页缩放，退出后题库不变', async (t) => {
      const count = await db.papers.count()
      let closed = 0
      const oldBitmap = globalThis.createImageBitmap
      const oldContext = window.HTMLCanvasElement.prototype.getContext
      t.after(() => {
        globalThis.createImageBitmap = oldBitmap
        window.HTMLCanvasElement.prototype.getContext = oldContext
      })
      const seen = []
      globalThis.createImageBitmap = async (file) => ({
        width: 800,
        height: 1600,
        name: file.name,
        close() {
          closed++
        },
      })
      window.HTMLCanvasElement.prototype.getContext = () => ({
        drawImage(img) {
          seen.push(img.name)
        },
      })
      await click('导入试卷')
      const input = $('[aria-label="打开原件"]')
      Object.defineProperty(input, 'files', {
        value: [new File(['A'], '甲.png'), new File(['B'], '乙.jpg')],
      })
      input.dispatchEvent(new window.Event('change', { bubbles: true }))
      await until(() => $('.original-reader canvas') && seen.length)
      assert.deepEqual(seen, ['甲.png'])
      $('.original-reader [aria-label="下一页"]').click()
      await until(() => seen.length === 2)
      assert.equal($('.original-reader h2').textContent, '乙.jpg')
      $('.original-reader [aria-label="放大"]').click()
      await tick()
      assert.equal($('.original-reader .surface').style.width, '125%')
      assert.equal(closed, 2)
      await click('返回导入')
      assert.equal(await db.papers.count(), count)
      $('dialog .close').click()
      await tick()
    })
    await t.test('识别风险 · 关闭、返回重查和三秒确认，预览和入库后均能改名', async () => {
      const count = await db.papers.count()
      await click('导入试卷')
      await click('粘贴文本')
      const type = async (selector, value) => {
        const el = $(selector)
        el.value = value
        el.dispatchEvent(new window.Event('input', { bubbles: true }))
        await tick()
      }
      await type(
        'dialog textarea',
        '08:18 Ci 4 和 Ed\n1.计算题 求 5 + 7。\n答案：12\n2.判断题 丢失�文字',
      )
      await click('识别试题')
      await until(() => $('.import-list .detail-link'))
      $('.import-list .detail-link').click()
      await click('改名')
      await type('input[aria-label="试卷名称"]', '数学测验')
      await click('保存名称')
      assert.match($('.review-title').textContent, /数学测验/)
      await click('返回导入预览')
      await click('确认导入 2 题')
      assert.ok($('[role=alertdialog] .btn').disabled)
      assert.match($('.warning-list').textContent, /乱码/)
      assert.match($('.warning-list').textContent, /第 2 题.*题干/)
      $('.issue-link').click()
      await until(() => $('[aria-label=判断题参考答案]'))
      await click('正确')
      assert.match($('.preview-key').textContent, /正确/)
      await click('留空')
      assert.match($('.preview-key').textContent, /待补充/)
      await click('更新预览')
      await click('返回导入预览')
      assert.equal(await db.papers.count(), count)
      await click('确认导入 2 题')
      $('.leave-import .btn').click()
      assert.equal(await db.papers.count(), count)
      await new Promise((resolve) => setTimeout(resolve, 3150))
      assert.equal(await db.papers.count(), count)
      const add = IDBObjectStore.prototype.add
      try {
        IDBObjectStore.prototype.add = function (...args) {
          if (this.name === 'questions') throw new DOMException('quota', 'QuotaExceededError')
          return add.apply(this, args)
        }
        await click('仍然导入')
        await until(() => find('重试保存'))
        assert.match($('.storage-issue').textContent, /空间不足/)
        assert.equal(await db.papers.count(), count)
      } finally {
        IDBObjectStore.prototype.add = add
      }
      await click('重试保存')
      await until(() => !$('dialog').open)
      assert.equal(await db.papers.count(), count + 1)
      await type('[aria-label="搜索试卷"]', '数学测验')
      await click('阅读模式')
      await until(() => $('.reading-list'))
      await click('返回题库')
      await type('[aria-label="搜索试卷"]', '数学测验')
      await click('查看详情')
      await click('改名')
      await type('input[aria-label="试卷名称"]', '数学期末')
      await click('保存名称')
      await click('返回题库')
      assert.equal((await db.papers.toArray()).find((p) => p.title === '数学期末').title, '数学期末')
      await click('练习记录')
      assert.match($('.saved-runs').textContent, /数学期末/)
      $('dialog .close').click()
      await type('[aria-label="搜索试卷"]', '数学期末')
      await click('刷题模式')
      await click('进入练习')
      await until(() => $('[aria-label="填写解答"]'))
      await type('[aria-label="填写解答"]', '我的计算过程\n5+7=12')
      await click('提交解答')
      await until(() => $('.result'))
      assert.match($('.result').textContent, /自行核对/)
    })
    window.close()
  },
)
