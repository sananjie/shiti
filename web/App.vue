<script setup lang="ts">
import { storageError } from './storageError.ts'
import { demo, workspace, workspaceName } from './workspace.ts'
import DemoGuide from './DemoGuide.vue'
import GuideStart from './GuideStart.vue'
import { samplePaper } from './sample.ts'
import { startWorkspace, stopWorkspace, saveState, saveError, flushFiles } from './fileWorkspace.ts'
import PaperOriginal from './PaperOriginal.vue'
import Materials from './Materials.vue'
import { releasePages } from './pageCanvas.ts'
import { PanelLeft, Sun, Moon, BookOpen, Contrast, ScrollText } from 'lucide-vue-next'
import { computed, nextTick, watchEffect, ref, shallowRef, onMounted, onBeforeUnmount } from 'vue'
import {
  Library,
  BookX,
  Bookmark,
  FileCheck2,
  Database,
  Plus,
  ArrowRight,
  ChevronRight,
  Search,
  Shuffle,
  ChartNoAxesColumn,
  FileText,
  Network,
  Cpu,
  Coffee,
  FolderOpen,
  X,
  Check,
  FolderInput,
  Trash2,
  Layers3,
  History,
  Compass,
  ArrowUpRight,
} from 'lucide-vue-next'
import {
  db,
  saveScans,
  connect,
  snapshot,
  removePaper,
  renamePaper,
  removePapers,
  setSubjects,
  saveCorrection,
  remember,
  type Snapshot,
} from './db.ts'
import StudyAction from './StudyAction.vue'
import { annotated, type Study } from './study.ts'
import ModePicker from './ModePicker.vue'
import LibraryShelf from './LibraryShelf.vue'
import Reading from './Reading.vue'
import ProgressPanel from './ProgressPanel.vue'
import { preference, prefer } from './preferences.ts'
import { autoCollect, switchCollection } from './mistakes.ts'
import RunList from './RunList.vue'
import RandomPicker from './RandomPicker.vue'
import SubjectBatch from './SubjectBatch.vue'
import ReviewPanel from './ReviewPanel.vue'
import { attention, mismatch, type Correction } from './review.ts'
import type { Question, Paper, Session } from './model.ts'
import ImportPanel from './ImportPanel.vue'
import StoragePanel from './StoragePanel.vue'
import Practice from './Practice.vue'
import Answers from './Answers.vue'

const nav = [
  { title: '我的题库', icon: Library },
  { title: '错题本', icon: BookX },
  { title: '收藏与存疑', icon: Bookmark },
  { title: '答案与解析', icon: FileCheck2 },
  { title: '资料库', icon: FolderOpen },
]
const palettes = ['明亮', '纸张', '夜间', '极简黑白', '黄纸护眼']
const samples = [
  '薄荷绿与白底',
  '柔和的米白底色',
  '深色背景',
  '黑白线条，紧凑排版',
  '暖黄纸面，宋体试题',
]
const studyPalette = ref(palettes.indexOf(preference('studyPalette')))
const studyOnly = ref(false)
function changePalette(i: number) {
  if (studyOnly.value) studyPalette.value = i
  else palette.value = i
}
function showThemes() {
  studyOnly.value = view.value
  open('theme')
}
const palette = ref(Math.max(0, palettes.indexOf(preference('palette'))))
const collapsed = ref(preference('rail') === 'mini')
const original = ref('')
watchEffect(() => {
  prefer('studyPalette', palettes[studyPalette.value] ?? '')
  prefer('palette', palettes[palette.value])
  prefer('rail', collapsed.value ? 'mini' : 'full')
})
function viewOriginal(id: string) {
  original.value = id
  modal.value = 'original'
}
function readPaper(p: Paper) {
  start(
    data.value.questions.filter((q) => q.paperId === p.id),
    p.title,
    '浏览',
    '浏览',
  )
}
async function convert(file: File, subject: string) {
  open('import')
  await nextTick()
  await importing.value?.fromLibrary(file, subject)
}
const origin = window.location.origin
const connected = ref(false)
const openError = ref<ReturnType<typeof storageError>>()
const blocked = ref(false)
const slow = ref(false)
const stage = ref('')
const duration = ref('')
let slowTimer: number
const alternate = workspace !== 'original'
const temporary = workspace === 'temporary'
const guide = ref<InstanceType<typeof GuideStart>>()
const sampleId = ref('')
const sampleError = ref(false)
function onBlocked() {
  blocked.value = true
}
const page = ref(0),
  view = ref(false),
  loading = ref(true),
  history = ref(false)
const activePalette = computed(() =>
  view.value && studyPalette.value >= 0 ? studyPalette.value : palette.value,
)
watchEffect(() => {
  document.documentElement.dataset.palette = palettes[activePalette.value]
})
const data = shallowRef<Snapshot>({
  format: 'shiti-1',
  studies: [],
  traces: [],
  papers: [],
  questions: [],
  attempts: [],
  session: undefined,
  paused: [],
})
const subject = ref(''),
  search = ref(''),
  filter = ref(0),
  alert = ref(''),
  toast = ref('')
const dialog = ref<HTMLDialogElement>(),
  modal = ref(''),
  selected = shallowRef<Paper>(),
  title = ref(''),
  category = ref('')
const confirmDelete = ref(false)
const editing = ref<InstanceType<typeof ReviewPanel>>()
const importing = ref<InstanceType<typeof ImportPanel>>()
const selectedPaper = computed(() => data.value.papers.find((p) => p.id === selected.value?.id))
const batchBusy = ref(false)
const storagePanel = ref<InstanceType<typeof StoragePanel>>()
const deleteError = ref('')
async function deleteSelection(ids: string[]) {
  if (batchBusy.value || !ids.length) return
  batchBusy.value = true
  deleteError.value = ''
  try {
    await removePapers(ids)
    batchBusy.value = false
    await done('已删除 ' + ids.length + ' 套试卷及关联记录')
  } catch (e) {
    deleteError.value = '删除未完成，未写入部分更改。' + (e instanceof Error ? e.message : '请重试。')
  } finally {
    batchBusy.value = false
  }
}
function cleared(message: string) {
  releasePages()
  palette.value = 0
  studyPalette.value = -1
  collapsed.value = false
  autoCollect.value = true
  pendingRun.value = undefined
  minutes.value = 0
  immersive.value = false
  history.value = false
  void done(message)
}
async function renameSelected(name: string) {
  if (!selectedPaper.value) throw Error('请重新选择试卷')
  await renamePaper(selectedPaper.value.id, name)
  title.value = name
  await refresh()
}
async function classify(ids: string[], name: string) {
  batchBusy.value = true
  try {
    await setSubjects(ids, name)
    await done('已将 ' + ids.length + ' 套试卷归入「' + name + '」')
  } catch (e) {
    close()
    fail(e)
  } finally {
    batchBusy.value = false
  }
}
async function saveQuestion(edit: Correction) {
  await saveCorrection(edit)
  await refresh()
}
let timer: number
function notify(msg: string) {
  toast.value = msg
  clearTimeout(timer)
  timer = window.setTimeout(() => (toast.value = ''), 3500)
}
function fail(e: unknown) {
  alert.value = '本地操作未完成。' + storageError(e).message
}
async function refresh(msg?: string) {
  const starting = !connected.value
  const startTime = performance.now()
  if (starting) {
    loading.value = true
    openError.value = undefined
    slow.value = false
    slowTimer = window.setTimeout(() => {
      slow.value = true
    }, 1500)
  }
  try {
    if (starting) {
      stage.value = alternate ? '启动独立工作区' : '打开浏览器数据库'
      await connect()
      if (demo && !sampleId.value) {
        stage.value = '载入示例卷'
        sampleError.value = false
        try {
          const sample = await samplePaper()
          await saveScans([sample])
          sampleId.value = sample.paper.id
        } catch (e) {
          sampleError.value = true
          throw e
        }
      } else if (alternate && !demo) {
        stage.value = '读取' + workspaceName
        await startWorkspace()
      }
      stage.value = '读取试卷和练习进度'
    }
    const next = await snapshot()
    next.questions.sort((a, b) => a.no - b.no)
    next.papers.sort(
      (a, b) =>
        a.subject.localeCompare(b.subject, 'zh') ||
        a.file.localeCompare(b.file, 'zh', { numeric: true }),
    )
    if (view.value && data.value.session) {
      const runs = next.session ? [next.session, ...next.paused] : next.paused
      const current = runs.find((r) => r.key === data.value.session?.key)
      if (current) {
        next.session = current
        next.paused = runs.filter((r) => r.key !== current.key)
      } else view.value = false
    }
    if (!next.session) view.value = false
    data.value = next
    connected.value = true
    if (starting && !alternate) {
      const url = new URL(window.location.href)
      const entry =
        url.searchParams.get('guide') === '1'
          ? 'guide'
          : url.searchParams.get('import') === '1'
            ? 'import'
            : ''
      if (entry) {
        url.searchParams.delete(entry)
        window.history.replaceState(null, '', url)
        open(entry)
      }
    }
    if (!next.papers.some((p) => p.subject === subject.value)) subject.value = ''
    if (msg) notify(msg)
    alert.value = ''
  } catch (e) {
    if (starting) {
      duration.value = ((performance.now() - startTime) / 1000).toFixed(1)
      openError.value = storageError(e)
    } else
      alert.value =
        (msg ? msg + '。' : '') + '列表未能刷新，当前仍显示上一次读取的内容。' + storageError(e).message
  } finally {
    if (starting) {
      window.clearTimeout(slowTimer)
      slow.value = false
      loading.value = false
      blocked.value = false
    }
  }
}
onMounted(() => {
  db.on('blocked', onBlocked)
  void refresh()
})
onBeforeUnmount(() => {
  db.on('blocked').unsubscribe(onBlocked)
  stopWorkspace()
  window.clearTimeout(slowTimer)
  clearTimeout(timer)
})

async function readStudy(a: Study) {
  close()
  await refresh()
  const map = new Map(data.value.questions.map((q) => [q.id, q]))
  const qs = a.ids.map((id) => map.get(id)).filter((q): q is Question => !!q)
  if (qs.length) launch(qs, a.title, '浏览', true, a.id)
}
async function saved(msg: string) {
  close()
  await refresh(msg)
}
async function pin(p: Paper) {
  try {
    await db.papers.update(p.id, { pinned: !p.pinned })
    close()
    await refresh(p.pinned ? '已取消置顶' : '已置顶')
  } catch (e) {
    fail(e)
  }
}
const practice = ref<InstanceType<typeof Practice>>()
function navigate(target: number | 'import' | 'storage') {
  const proceed = () => {
    if (typeof target === 'number') go(target)
    else {
      if (practice.value && active.value?.immersive) go(0)
      open(target)
    }
  }
  if (practice.value && active.value?.immersive) practice.value.requestLeave(proceed)
  else proceed()
}
function go(i: number) {
  if (view.value) void refresh()
  original.value = ''
  page.value = i
  view.value = false
  filter.value = 0
  search.value = ''
  subject.value = ''
  window.scrollTo(0, 0)
}
const reviewId = ref('')
function open(name: string, p?: Paper, qid = '') {
  reviewId.value = qid
  selected.value = p
  title.value = p?.title || ''
  category.value = p?.subject || ''
  confirmDelete.value = false
  deleteError.value = ''
  modal.value = name
  dialog.value?.showModal()
}
function close() {
  if (guide.value?.busy) return
  if ((modal.value === 'remove' && batchBusy.value) || storagePanel.value?.busy) return
  if (editing.value?.canLeave() === false || importing.value?.canLeave() === false) return
  dialog.value?.close()
  modal.value = ''
}
async function done(msg: string) {
  close()
  go(0)
  await refresh(msg)
}
async function imported(msg: string, readId?: string) {
  await done(msg)
  const paper = data.value.papers.find((p) => p.id === readId)
  if (paper) readPaper(paper)
}
async function changePaper(remove = false) {
  const p = selected.value
  if (!p) return
  try {
    if (remove) await removePaper(p.id)
    else await renamePaper(p.id, title.value, category.value)
    await done(remove ? '已移除此试卷和关联记录' : '已保存试卷信息')
  } catch (e) {
    close()
    fail(e)
  }
}
const subjects = computed(() => Array.from(new Set(data.value.papers.map((p) => p.subject))))
const last = computed(() => new Map(data.value.attempts.map((a) => [a.qid, a])))
const misses = computed(() => {
  const counts = new Map<string, number>()
  for (const a of data.value.attempts)
    if (a.result === false) counts.set(a.qid, (counts.get(a.qid) || 0) + 1)
  return counts
})
const active = computed(() => data.value.session)
const sets = computed(() =>
  page.value === 1 ? ['我的错题', '反复答错', '已订正', '全部近期答错'] : ['我的收藏', '标记存疑'],
)
function inSet(q: Question) {
  if (page.value === 1) {
    const result = last.value.get(q.id)?.result
    const errors = misses.value.get(q.id) || 0
    return [
      q.inMistakes ?? result === false,
      result === false && errors >= 2,
      result === true && errors > 0,
      result === false,
    ][filter.value]
  }
  if (page.value === 2) return filter.value ? q.unsure : q.favorite
  return true
}
const annotationCount = computed(() => {
  const totals = new Map<string, number>()
  for (const t of data.value.traces) if (annotated(t)) totals.set(t.qid, (totals.get(t.qid) || 0) + 1)
  return totals
})
const available = computed(() =>
  data.value.papers
    .map((p) => {
      const qs = data.value.questions.filter((q) => q.paperId === p.id && inSet(q))
      const done = qs.filter((q) => last.value.has(q.id)).length
      const missing = qs.filter((q) => !q.answer).length
      const needsReview = attention(p, qs) > 0 || mismatch(p, qs)
      const [icon, color] = /java/i.test(p.subject)
        ? [Coffee, 'orange']
        : /计网|网络/.test(p.subject)
          ? [Network, 'blue']
          : /计原|组成/.test(p.subject)
            ? [Cpu, 'violet']
            : [FileText, 'green']
      return {
        p,
        qs,
        errors: qs.filter((q) => last.value.get(q.id)?.result === false).length,
        notes: qs.reduce((n, q) => n + (annotationCount.value.get(q.id) || 0) + (q.memo ? 1 : 0), 0),
        practiced: Math.max(p.lastPractice || 0, ...qs.map((q) => last.value.get(q.id)?.time || 0)),
        done,
        missing,
        icon,
        color,
        needsReview,
      }
    })
    .filter((c) => c.qs.length),
)
const cards = computed(() =>
  available.value.filter(
    ({ p, qs }) =>
      qs.length &&
      (!subject.value || subject.value === p.subject) &&
      (!search.value.trim() ||
        [p.subject, p.title, p.file, ...qs.flatMap((q) => [q.stem, q.explanation, q.memo, ...q.options])]
          .join(' ')
          .toLowerCase()
          .includes(search.value.trim().toLowerCase())),
  ),
)
const all = computed(() => cards.value.flatMap((c) => c.qs))
const minutes = ref(0)
const immersive = ref(preference('mode') === 'sheet')
const pendingRun = shallowRef<{ qs: Question[]; name: string; category: Session['category'] }>()
const starting = ref(false)
const resumable = computed(() => {
  const list = pendingRun.value?.qs
  if (!list || pendingRun.value?.category !== '按卷') return
  return [active.value, ...data.value.paused].find(
    (r) =>
      r?.mode === '练习' &&
      !r.submitted &&
      r.ids.length === list.length &&
      r.ids.every((id, i) => id === list[i].id),
  )
})
function updateSession(session: Session) {
  if (active.value?.key === session.key) data.value = { ...data.value, session }
}
async function bookmark(index: number) {
  const s = active.value
  if (!s || index === s.index) return
  try {
    updateSession(await remember({ ...s, index }))
  } catch (e) {
    fail(e)
  }
}
async function move(s: Session, fresh = false) {
  if (fresh && starting.value) return
  if (fresh) starting.value = true
  try {
    const session = await remember(s, fresh)
    const runs = data.value.session ? [data.value.session, ...data.value.paused] : data.value.paused
    data.value = { ...data.value, session, paused: runs.filter((item) => item.key !== session.key) }
    if (modal.value) close()
    view.value = true
    window.scrollTo(0, 0)
  } catch (e) {
    close()
    fail(e)
  } finally {
    if (fresh) starting.value = false
  }
}
function start(
  qs: Question[],
  name: string,
  mode: Session['mode'] = '练习',
  category: Session['category'] = mode === '浏览' ? '浏览' : page.value === 0 ? '按卷' : '专项',
) {
  if (!qs.length) return
  if (mode === '浏览') return launch(qs, name, category, true)
  pendingRun.value = { qs, name, category }
  if (modal.value) {
    modal.value = 'mode'
    dialog.value?.scrollTo?.(0, 0)
  } else open('mode')
}
function launch(
  qs: Question[],
  name: string,
  category: Session['category'],
  browse = false,
  initialArchive?: string,
  index = 0,
) {
  const run = crypto.randomUUID()
  if (!browse) prefer('mode', immersive.value ? 'sheet' : 'instant')
  const sheet = !browse && immersive.value
  const opened = move(
    {
      initialArchive,
      key: run,
      run,
      ids: qs.map((q) => q.id),
      index,
      name,
      mode: browse ? '浏览' : '练习',
      category,
      ...(sheet ? { immersive: true, drafts: qs.map(() => '') } : {}),
      ...(sheet && minutes.value > 0 ? { deadline: Date.now() + minutes.value * 60000 } : {}),
    },
    true,
  )
  minutes.value = 0
  return opened
}

// Keep one practice and one reading session, even when stepping backwards.
const tourRuns: Partial<Record<Session['mode'], string>> = {}
async function visitTour(screen: 'home' | 'practice' | 'reading' | 'review') {
  if (!demo) return false
  await refresh()
  const paper = data.value.papers.find((p) => p.id === sampleId.value)
  if (!paper) return false
  const qs = data.value.questions.filter((q) => q.paperId === paper.id)
  const index = qs.findIndex((q) => q.no === 4)
  if (index < 0) return false
  if (screen === 'home' || screen === 'review') {
    go(screen === 'home' ? 0 : 2)
    if (screen === 'review' && !qs[index].favorite) filter.value = 1
    return true
  }
  const read = screen === 'reading'
  const mode = read ? '浏览' : '练习'
  const previous = [active.value, ...data.value.paused].find((s) => s && s.run === tourRuns[mode])
  if (previous) await move({ ...previous, index })
  else {
    immersive.value = false
    await launch(qs, paper.title, read ? '浏览' : '按卷', read, read ? tourRuns.练习 : undefined, index)
  }
  if (!view.value || active.value?.mode !== mode) return false
  tourRuns[mode] = active.value.run
  return true
}
function random(qs: Question[], name: string) {
  launch(qs, name, '随机')
}
async function finish() {
  try {
    if (!active.value) return
    await db.sessions.delete(active.value.key)
    view.value = false
    go(0)
    await refresh('本轮已结束，所有已提交的记录均已保存')
  } catch (e) {
    fail(e)
  }
}
function resetSearch() {
  subject.value = ''
  search.value = ''
}
</script>

<template>
  <header class="top" :class="{ mini: collapsed || view }">
    <div class="shell top-inner">
      <button class="brand" @click="navigate(0)"><img src="/icon.svg" alt="" />拾题</button>
      <button
        class="link fold"
        v-if="!view"
        @click="collapsed = !collapsed"
        :aria-label="collapsed ? '展开侧边栏' : '收起侧边栏'"
      >
        <PanelLeft />
      </button>
      <nav>
        <button
          v-for="(item, i) in nav"
          :title="item.title"
          :aria-label="item.title"
          :key="i"
          :disabled="!connected"
          :class="{ active: !view && page === i }"
          @click="navigate(i)"
        >
          <component :is="item.icon" /><span>{{ item.title }}</span>
        </button>
      </nav>
      <div class="actions row">
        <button
          v-if="!demo && !view"
          class="btn"
          title="新手指南"
          aria-label="新手指南"
          :disabled="!connected"
          @click="open('guide')"
        >
          <Compass /><span>新手指南</span>
        </button>
        <button
          class="btn palette"
          :title="'主题设置 · ' + palettes[activePalette]"
          aria-label="主题设置"
          @click="showThemes"
        >
          <component :is="[Sun, BookOpen, Moon, Contrast, ScrollText][activePalette]" /><span>{{
            palettes[activePalette]
          }}</span>
        </button>
        <button
          class="btn"
          title="本地数据与备份"
          aria-label="本地数据与备份"
          :disabled="!connected"
          @click="navigate('storage')"
        >
          <Database /><span>本地数据</span>
        </button>
        <button
          v-if="!demo && (page !== 0 || view)"
          class="primary"
          aria-label="导入试卷"
          title="导入试卷"
          :disabled="!connected"
          @click="navigate('import')"
        >
          <Plus />导入试卷
        </button>
      </div>
    </div>
  </header>
  <main class="shell">
    <DemoGuide
      v-if="demo && connected"
      :data="data"
      :sample-id="sampleId"
      :visit="visitTour"
      @act="(action) => practice?.tourAction(action)"
    />
    <aside
      v-else-if="alternate && connected"
      class="workspace-banner"
      :class="{ caution: temporary || saveState === 'failed' }"
      role="status"
    >
      <div>
        <b>{{ workspaceName }}</b>
        <span v-if="temporary">关闭或刷新后内容会消失，请先导出 ZIP。</span>
        <span v-else-if="saveState === 'failed'">未能保存到文件。{{ saveError }} 请先导出备份。</span>
        <span v-else-if="saveState === 'pending'">正在保存到本机文件，请保留此页…</span>
        <span v-else>已保存到此浏览器的独立文件，与原题库分开。</span>
      </div>
      <div class="row wrap">
        <button v-if="saveState === 'failed'" class="link" @click="flushFiles()">重试保存</button>
        <button class="link" @click="navigate('storage')">备份与恢复</button>
        <a href="./" target="_blank" rel="noopener">打开原题库</a>
      </div>
    </aside>
    <p class="warning notice" role="alert" v-if="alert">
      {{ alert }} <button @click="refresh()">重试</button>
    </p>
    <div v-if="demo && !connected" class="empty" role="status">
      <Compass />
      <h2>{{ sampleError || openError ? '示例卷暂时无法打开' : '正在准备示例卷…' }}</h2>
      <p v-if="sampleError || openError">请确认站点服务可用，再重新载入。你的题库未受影响。</p>
      <button v-if="!loading" class="primary" @click="refresh()">重新载入</button>
      <a href="./">返回我的题库</a>
    </div>
    <div v-else-if="loading && !slow && !blocked" class="empty" role="status">
      <strong>正在{{ stage }}…</strong>
    </div>
    <section
      v-else-if="loading || openError"
      class="panel stack storage-issue"
      :role="openError ? 'alert' : 'status'"
    >
      <div class="row">
        <Database />
        <h2 v-if="blocked">正在等待其他拾题页面关闭</h2>
        <h2 v-else-if="loading">{{ workspaceName }}打开较慢</h2>
        <h2 v-else>暂时无法读取{{ alternate ? workspaceName : '本地题库' }}</h2>
      </div>
      <p v-if="blocked">请先保存其他拾题页面的草稿，再关闭那些页面。此页会自动继续。</p>
      <p v-else-if="loading">正在{{ stage }}，可以留在这里等候，也可以先打开其他工作区。</p>
      <p v-else-if="openError">{{ openError.message }}</p>
      <p class="muted" v-if="!alternate">请不要清除站点数据。原题库仍使用之前的浏览器配置和网址。</p>
      <div class="row wrap workspace-options">
        <button v-if="!loading" class="primary" @click="refresh()">重新连接</button>
        <a v-if="!alternate" href="?storage=files" :class="loading ? 'primary' : 'btn'">使用备用题库</a>
        <a v-else href="./" class="btn">返回原题库</a>
        <a v-if="!temporary" href="?storage=temporary" class="link">临时练习</a>
      </div>
      <div v-if="!temporary" class="workspace-hints">
        <p v-if="!alternate">
          <b>备用题库</b> 单独保存到此浏览器的本地文件，不会覆盖原题库。再次使用请打开同一备用入口。
        </p>
        <p><b>临时练习</b> 可以导入和刷题，关闭前需导出 ZIP。两个入口都可打开 .shiti 草稿。</p>
      </div>
      <details v-if="openError">
        <summary>查看连接信息</summary>
        <p>{{ origin }} · {{ alternate ? workspaceName : 'IndexedDB · ' + db.name }}</p>
        <p>{{ stage }} · 用时 {{ duration }} 秒</p>
        <small>{{ openError.details }}</small>
      </details>
    </section>
    <Reading
      v-else-if="view && active && (active.mode === '浏览' || active.submitted)"
      :key="active.run"
      :data="data"
      :history="history"
      @records="refresh().then(() => open('archives'))"
      @copy="open('copy')"
      @exit="go(0)"
      @toggle="history = !history"
      @refresh="refresh"
      @position="bookmark"
      @edit="(p, qid) => open('review', p, qid)"
      @finish="finish"
      @retry="(qs) => start(qs, '本轮错题', '练习', '专项')"
    />
    <Practice
      v-else-if="view && active"
      ref="practice"
      :key="active.run"
      @saved="updateSession"
      :data="data"
      :history="history"
      @copy="open('copy')"
      @exit="navigate(0)"
      @toggle="history = !history"
      @refresh="refresh"
      @move="move"
      @finish="finish"
      @restart="(qs, name, category) => start(qs, name, '练习', category)"
    />
    <Materials v-else-if="page === 4" :papers="data.papers" @read="readPaper" @convert="convert" />
    <Answers v-else-if="page === 3" :data="data" @updated="refresh">
      <button class="btn" @click="go(4)"><FolderOpen />资料库</button>
    </Answers>
    <template v-else>
      <div class="heading wrap library-heading">
        <h1>
          {{ page === 0 ? '我的试卷' : nav[page].title }}
          <small>{{ cards.length }} 套 · {{ all.length }} 题</small>
        </h1>
        <div class="row wrap library-actions">
          <div class="search">
            <Search /><input
              aria-label="搜索试卷"
              type="search"
              placeholder="搜索试卷、题目或笔记"
              v-model="search"
            />
          </div>
          <button v-if="available.length" class="btn library-random" @click="open('random')">
            <Shuffle />随机练习
          </button>
          <template v-if="page === 0">
            <button class="btn" @click="open('runs')"><History />练习记录</button>
            <button class="btn" v-if="cards.length" @click="open('manage')">管理</button>
            <button v-if="!demo" class="primary import-main" @click="open('import')">
              <Plus />导入试卷
            </button>
          </template>
        </div>
      </div>
      <div v-if="page" class="subrow wrap">
        <div class="segments wrap">
          <button
            v-for="(set, i) in sets"
            :key="set"
            @click="filter = i"
            :class="{ active: filter === i }"
          >
            {{ set }}
          </button>
        </div>
        <button class="primary" :disabled="!all.length" @click="start(all, sets[filter])">
          练习全部 {{ all.length }} 题 <ArrowRight />
        </button>
      </div>
      <div v-if="page === 1" class="row wrap">
        <label class="row"
          ><input type="checkbox" :checked="autoCollect" @change="switchCollection" />答错自动收录</label
        >
        <small>关闭后可在答题结果或「全部近期答错」中手动加入。答对后自动订正。</small>
      </div>
      <small v-if="page === 1 && (filter === 1 || filter === 2)" class="filter-hint">{{
        filter === 1 ? '累计答错至少两次，且最近一次仍答错。' : '曾在本机答错、最近一次已答对的题目。'
      }}</small>
      <LibraryShelf
        v-if="data.papers.length"
        :cards="cards"
        :available="available"
        :subjects="subjects"
        :home="!page"
        v-model:subject="subject"
        v-model:history="history"
        @pin="pin"
        @open="open"
        @start="start"
      >
        <template #progress
          ><button v-if="!page" class="link" @click="open('progress')">
            <ChartNoAxesColumn />复习概览
          </button></template
        >
        <template #empty>
          <div class="empty">
            <Layers3 />
            <h2>
              {{ search || subject ? '没有匹配的试卷' : page === 1 ? '暂无这类错题' : '暂无标记' }}
            </h2>
            <button v-if="search || subject" class="btn" @click="resetSearch">重置筛选</button>
            <button v-else class="btn" @click="go(0)">返回题库</button>
          </div></template
        >
      </LibraryShelf>
      <div v-if="!data.papers.length" class="empty">
        <FolderOpen />
        <h2>还没有试卷</h2>
        <p>点击「添加试卷」，拖入文件或文件夹，按科目整理试题。</p>
        <div class="row wrap welcome-actions">
          <button class="btn" @click="open('import')"><Plus />添加试卷</button>
          <a v-if="!demo" class="primary" href="?demo=1" target="_blank" rel="noopener">
            <Compass />体验示例试卷 <ArrowUpRight />
          </a>
        </div>
      </div>
    </template>
  </main>
  <dialog
    ref="dialog"
    :class="{ roomy: ['review', 'batch', 'remove', 'import', 'progress', 'original'].includes(modal) }"
    @cancel.prevent="close"
    @click.self="close"
  >
    <div class="modal stack">
      <button class="icon-btn close" aria-label="关闭" @click="close"><X /></button>
      <GuideStart v-if="modal === 'guide'" ref="guide" @added="done" />
      <template v-if="modal === 'theme'">
        <h2>主题设置</h2>
        <div class="segments theme-scope" role="group" aria-label="设置范围">
          <button :class="{ active: !studyOnly }" :aria-pressed="!studyOnly" @click="studyOnly = false">
            全站默认
          </button>
          <button :class="{ active: studyOnly }" :aria-pressed="studyOnly" @click="studyOnly = true">
            阅读与刷题
          </button>
        </div>
        <div class="theme-list">
          <button v-if="studyOnly" :aria-pressed="studyPalette === -1" @click="changePalette(-1)">
            <span class="theme-sample" :data-sample="palettes[palette]"><BookOpen /></span>
            <span
              >跟随全站<small>当前为{{ palettes[palette] }}</small></span
            ><Check v-if="studyPalette === -1" />
          </button>
          <button
            v-for="(name, i) in palettes"
            :key="name"
            :aria-pressed="(studyOnly ? studyPalette : palette) === i"
            @click="changePalette(i)"
          >
            <span class="theme-sample" :data-sample="name">拾 Aa</span>
            <span
              >{{ name }}<small>{{ samples[i] }}</small></span
            >
            <Check v-if="(studyOnly ? studyPalette : palette) === i" />
          </button>
        </div>
        <div class="split">
          <small>{{
            studyOnly
              ? '仅用于整卷阅读、刷题和交卷回顾。'
              : studyPalette === -1
                ? '阅读和刷题也会使用此主题。'
                : '阅读和刷题已单独设置为「' + palettes[studyPalette] + '」。'
          }}</small>
          <button class="primary" @click="close">完成</button>
        </div>
      </template>
      <ProgressPanel
        v-if="modal === 'progress'"
        :data="data"
        @practice="(qs, name) => start(qs, name, '练习', '专项')"
      />
      <template v-if="modal === 'mode' && pendingRun">
        <h2>选择练习模式</h2>
        <p class="muted">{{ pendingRun.name }} · 共 {{ pendingRun.qs.length }} 题</p>
        <div v-if="resumable" class="notice split wrap">
          <span>上次练到第 {{ resumable.index + 1 }} 题</span
          ><button class="soft" @click="move(resumable)">继续练习</button>
        </div>
        <ModePicker v-model="immersive" v-model:minutes="minutes" />
        <div class="split wrap">
          <small>下次默认使用本次选择</small
          ><button
            class="primary"
            :disabled="starting"
            @click="launch(pendingRun.qs, pendingRun.name, pendingRun.category)"
          >
            {{ resumable ? '重新练习' : '进入练习' }} <ArrowRight />
          </button>
        </div>
      </template>
      <RunList
        v-if="modal === 'runs' || modal === 'archives'"
        :archives="modal === 'archives'"
        :data="data"
        @resume="move"
        @refresh="refresh"
        @read="readStudy"
      />
      <StudyAction
        v-if="modal === 'copy' && active"
        :run="active.run"
        :title="active.name"
        @done="saved"
        @cancel="close"
      />
      <template v-if="modal === 'manage'"
        ><h2>管理试卷</h2>
        <button class="btn" @click="open('batch')"><FolderInput />批量分科</button>
        <button class="btn" @click="open('remove')"><Trash2 />批量删除</button></template
      >
      <RandomPicker
        v-if="modal === 'random'"
        :papers="available.map((c) => ({ paper: c.p, questions: c.qs }))"
        :initial="cards.map((c) => c.p.id)"
        :scope="page === 0 ? '' : sets[filter]"
        @start="random"
        ><ModePicker v-model="immersive" v-model:minutes="minutes"
      /></RandomPicker>
      <ImportPanel
        v-if="modal === 'import'"
        ref="importing"
        :subjects="subjects"
        :existing="data.papers.map((p) => p.id)"
        @done="imported"
        @cancel="close"
      />
      <template v-if="modal === 'batch' || modal === 'remove'">
        <h2>{{ modal === 'batch' ? '批量分科' : '批量删除试卷' }}</h2>
        <p v-if="modal === 'remove'" class="muted">
          可选择当前筛选范围内的 {{ cards.length }} 套试卷，包含所有分页。原文件不会被删除。
        </p>
        <p v-else class="muted">勾选要调整的试卷。分科不会改变题目和作答记录。</p>
        <SubjectBatch
          :papers="cards.map((c) => c.p)"
          :subjects="subjects"
          :busy="batchBusy"
          :removing="modal === 'remove'"
          :data="data"
          @remove="deleteSelection"
          @assign="classify"
          v-if="cards.length"
        />
        <p v-else>当前筛选没有匹配的试卷。</p>
        <p role="alert" v-if="deleteError" class="warning">{{ deleteError }}</p>
      </template>
      <ReviewPanel
        v-if="modal === 'review' && selectedPaper"
        ref="editing"
        :paper="selectedPaper"
        :selected-id="reviewId"
        :questions="data.questions.filter((q) => q.paperId === selectedPaper!.id)"
        :commit="saveQuestion"
        :rename="renameSelected"
        @back="close"
      />
      <StoragePanel
        v-if="modal === 'storage'"
        ref="storagePanel"
        :data="data"
        @done="done"
        @cleared="cleared"
      />
      <PaperOriginal
        v-if="modal === 'original' && selected?.originals?.includes(original)"
        :id="original"
        @back="modal = 'edit'"
      />
      <template v-if="modal === 'edit' && selected">
        <h2>管理试卷</h2>
        <button class="btn" @click="pin(selected)">
          {{ selected.pinned ? '取消置顶' : '置顶试卷' }}
        </button>
        <button class="btn" @click="modal = 'review'">查看详情与修正题目 <ChevronRight /></button>
        <label class="field">科目<input v-model="category" /></label>
        <label class="field">标题<input v-model="title" /></label>
        <p class="muted">源文件 · {{ selected.file }}</p>
        <button v-for="(id, i) in selected.originals" :key="id" class="link" @click="viewOriginal(id)">
          <BookOpen />打开保存的原件 {{ (selected.originals?.length || 0) > 1 ? i + 1 : '' }}
        </button>
        <div class="split">
          <button class="link warning" @click="confirmDelete = true">移除试卷</button
          ><button class="primary" :disabled="!title.trim() || !category.trim()" @click="changePaper()">
            保存修改
          </button>
        </div>
        <p v-if="confirmDelete" class="warning">
          将移除本卷的作答、存档和笔迹，结束含本卷题目的练习与浏览（混合存档保留其他试卷的内容）。其他试卷的已提交记录和原文件保留。
        </p>
        <button v-if="confirmDelete" class="primary danger" @click="changePaper(true)">
          确认移除这套试卷和作答记录
        </button>
      </template>
    </div>
  </dialog>
  <div class="toast" role="status" v-if="toast"><Check />{{ toast }}</div>
</template>
<style scoped>
.welcome-actions {
  justify-content: center;
}
.welcome-actions a {
  text-decoration: none;
}
</style>
