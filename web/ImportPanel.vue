<script setup lang="ts">
import { computed, ref, shallowRef, onBeforeUnmount, toRaw, watch } from 'vue'
import {
  Upload,
  BookOpen,
  FileText,
  ScanText,
  FileDown,
  FolderOpen,
  ClipboardPaste,
  ArrowLeft,
  TriangleAlert,
  FolderInput,
  Check,
  ChevronRight,
} from 'lucide-vue-next'
import { releasePages } from './pageCanvas.ts'
import CutEditor from './CutEditor.vue'
import { detectLayout, layoutScan, type Layout } from './layout.ts'
import { importIssues, type ImportIssue } from './recognition.ts'
import { storageError } from './storageError.ts'
import { checkLocalReader, readerIssue } from './readerStatus.ts'
import { draftFile, readDraft } from './backup.ts'
import { scanBatch } from './parse.ts'
import {
  groupLocal,
  folderSources,
  selectionSources,
  readSources,
  type PickFolder,
  type Source,
} from './folders.ts'
import { droppedSources } from './drop.ts'
import { importAccept, extension, maxFileSize, isPicture } from './formats.ts'
import { exampleCsv } from './table.ts'
import { saveScans } from './db.ts'
import type { InputText, Scan } from './model.ts'
import { attention, correct, mismatch, type Correction } from './review.ts'
import OriginalReader from './OriginalReader.vue'
import OcrPanel from './OcrPanel.vue'
import ReviewPanel from './ReviewPanel.vue'
const props = defineProps<{ existing: string[]; subjects: string[] }>()
const emit = defineEmits<{ done: [text: string, readId?: string]; cancel: [] }>()
const meta = document.querySelector('meta[name=shiti-folder]')
const local = meta?.getAttribute('content')
const mixed = meta?.hasAttribute('data-mixed')
const progress = ref('')
// Keep directory names in the preview only. A paper retains just the original file name.
const sourcePaths = shallowRef<string[]>([])
const rootFolder = computed(() => {
  const [first] = sourcePaths.value
  if (!first?.includes('/')) return ''
  const root = first.split('/')[0]
  return sourcePaths.value.every((path) => path.startsWith(root + '/')) ? root : ''
})
const showingWarnings = computed(() => report.value.filter((s) => s.warnings?.length && !isDuplicate(s)))
const csvTemplate = 'data:text/csv;charset=utf-8,' + encodeURIComponent(exampleCsv)
function updateProgress(status: string) {
  progress.value = status
}
function describeGroup(files: Source[]) {
  const kinds = new Set(files.map((f) => extension(f.path)))
  return files.length + ' 个 ' + (kinds.size === 1 ? extension(files[0].path).toUpperCase() : '文件')
}
const ocr = ref(false)
const method = ref<'cut' | 'text' | 'phone'>('cut')
const imageMode = ref<'text' | 'cut'>('text')
const byFolder = ref(false)
const queued = shallowRef<Source[]>([])
const pdfCount = computed(() => queued.value.filter(isPdf).length)
function isPdf(src: Source) {
  return !src.issue && extension(src.path) === 'pdf'
}
const autoSubject = computed(() => {
  const taken = new Set(props.subjects)
  const digits = '零一二三四五六七八九'
  function numeral(n: number): string {
    if (n < 10) return digits[n]
    if (n >= 10000) return String(n)
    const [unit, word] =
      n < 100 ? ([10, '十'] as const) : n < 1000 ? ([100, '百'] as const) : ([1000, '千'] as const)
    const last = n % unit
    return (
      (n < 20 ? '' : digits[Math.floor(n / unit)]) +
      word +
      (last
        ? (last < unit / 10 ? '零' : '') + (last >= 10 && last < 20 ? '一' : '') + numeral(last)
        : '')
    )
  }
  for (let i = 1; ; i++) {
    const name = '未命名' + numeral(i)
    if (!taken.has(name)) return name
  }
})
const retain = ref(true)
const openReading = ref(true)
const singleCut = computed(
  () => selected.value.length === 1 && selected.value[0].questions.some((q) => q.regions?.length),
)
const cutting = ref(-1)
const editor = ref<InstanceType<typeof CutEditor>>()
const layouts = new Map<File, Layout>()
const corrected = new Set<string>()
const activeCut = shallowRef<Layout>()
const targetPage = ref<number>()
function cutAt(index: number, page?: number) {
  const file = report.value[index]?.files?.[0]
  const layout = file && layouts.get(file)
  if (
    layout &&
    corrected.has(report.value[index].paper.id) &&
    !window.confirm('重新应用切题会重建这份试卷，已手动修改的题目和答案会被替换。继续调整？')
  )
    return
  if (layout) {
    targetPage.value = page
    cutting.value = index
    activeCut.value = layout
  }
}
function sectionSummary(layout?: Layout) {
  if (!layout?.sections?.length) return ''
  const groups = new Map<string, number>()
  for (const cut of layout.cuts) {
    const section = cut.section || cut.kind
    groups.set(section, (groups.get(section) || 0) + 1)
  }
  return '（' + [...groups].map(([name, n]) => name + ' ' + n + ' 题').join(' · ') + '）'
}
function finishCuts(layout: Layout, name: string) {
  const index = cutting.value,
    s = report.value[index],
    file = s.files![0]
  const next = layoutScan(file, layout, name, s.paper.subject)
  layouts.set(file, layout)
  corrected.delete(s.paper.id)
  report.value = report.value.map((v, i) => (i === index ? next : v))
  if ((!s.skipped && checked.value.includes(s.paper.id)) || s.skipped)
    checked.value = [...checked.value.filter((id) => id !== s.paper.id), next.paper.id]
  cutting.value = -1
}
async function readBatch(sources: Source[], recognize: Parameters<typeof readSources>[2]) {
  const inputs: InputText[] = []
  for (const [i, src] of sources.entries()) {
    const prefix = i + 1 + ' / ' + sources.length + '　' + src.path.split('/').at(-1)
    const show = (msg: string) => updateProgress(prefix + ' · ' + msg)
    if (src.open && !src.issue && extension(src.path) === 'shiti') {
      try {
        inputs.push(...(await readDraft(await src.open())))
      } catch {
        inputs.push({ path: src.path, text: '', issue: '无法读取导入草稿，请选择完整的 .shiti 文件。' })
      }
      continue
    }
    const pdf = extension(src.path) === 'pdf'
    if (
      src.open &&
      !src.issue &&
      ((pdf && method.value === 'cut') || (imageMode.value === 'cut' && isPicture(src.path)))
    ) {
      const controller = new AbortController()
      try {
        const file = await src.open()
        if (file.size > maxFileSize) throw Error('单个文件不能超过 40 MB。')
        if (pdf) recognizing.value = controller
        const layout = await detectLayout(file, show, controller.signal)
        controller.signal.throwIfAborted()
        const prepared = layoutScan(file, layout, file.name.replace(/\.[^.]+$/, ''), '未分类')
        layouts.set(file, layout)
        inputs.push({ path: src.path, text: '', prepared })
      } catch (e) {
        inputs.push({
          path: src.path,
          text: '',
          issue: controller.signal.aborted
            ? '已停止处理此文件。'
            : e instanceof Error && e.message.includes('40 MB')
              ? e.message
              : (readerIssue(e) ?? '原卷读取失败，请确认文件可正常打开，或改用其他导入方式。'),
        })
      } finally {
        recognizing.value = undefined
      }
      continue
    }
    inputs.push(
      ...(await readSources(
        [src],
        (msg) => updateProgress(msg.replace(/^1 \/ 1/, i + 1 + ' / ' + sources.length)),
        recognize,
        pdf && method.value === 'phone',
      )),
    )
  }
  return inputs
}
const originals = shallowRef<File[]>([])
const originalInput = ref<HTMLInputElement>()
function viewOriginal(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  error.value = ''
  if (files.some((f) => f.size > maxFileSize)) {
    error.value = '单个文件不能超过 40 MB。'
    return
  }
  if (
    !files.every((f) => isPicture(f.name)) &&
    !(files.length === 1 && extension(files[0].name) === 'pdf')
  ) {
    error.value = '原件阅读支持一份 PDF 或多张 JPG、PNG、WebP 图片。'
    return
  }
  originals.value = files
}
const busy = ref(false),
  paste = ref(false),
  text = ref(''),
  subject = ref(''),
  error = ref('')
function toggleInput(mode: 'paste' | 'ocr') {
  paste.value = mode === 'paste' && !paste.value
  ocr.value = mode === 'ocr' && !ocr.value
}
const dragging = ref(false)
const manualOcr = ref(false)
const locked = computed(() => busy.value || manualOcr.value)
const pending = ref<InputText[]>([])
const scans = computed(() => pending.value.filter((doc) => doc.ocr === 'recognized'))
const scanIndex = ref(0)
const currentScan = computed(() => scans.value[scanIndex.value])
const typo = ref('')
const replacement = ref('')
const lastChange = shallowRef<{ before: string; after: string; count: number }>()
const matches = computed(() => {
  if (!typo.value || !currentScan.value) return 0
  return currentScan.value.text.split(typo.value).length - 1
})
watch(currentScan, () => {
  typo.value = replacement.value = ''
  lastChange.value = undefined
})
function replaceTypos() {
  const doc = currentScan.value
  if (
    !doc ||
    busy.value ||
    !matches.value ||
    !replacement.value.trim() ||
    replacement.value === typo.value
  )
    return
  const before = doc.text
  // Both inputs are literal, including characters such as $ in math or Java.
  const after = before.split(typo.value).join(replacement.value)
  lastChange.value = { before, after, count: matches.value }
  doc.text = after
}
function undoTypos() {
  if (!lastChange.value || currentScan.value?.text !== lastChange.value.after) return
  currentScan.value.text = lastChange.value.before
  lastChange.value = undefined
}
const recognizing = shallowRef<AbortController>()
function guardNavigation(event: DragEvent) {
  if (event.dataTransfer?.types?.includes('Files')) event.preventDefault()
}
function protectDraft(event: BeforeUnloadEvent) {
  if (!committed.value && (valid.value.length || pending.value.length)) {
    event.preventDefault()
    event.returnValue = true
  }
}
window.addEventListener('beforeunload', protectDraft)
window.addEventListener('dragover', guardNavigation)
window.addEventListener('drop', guardNavigation)
onBeforeUnmount(() => {
  releasePages()
  window.removeEventListener('beforeunload', protectDraft)
  window.removeEventListener('dragover', guardNavigation)
  window.removeEventListener('drop', guardNavigation)
  recognizing.value?.abort()
  window.clearInterval(waitTimer)
})
function dragOver(event: DragEvent) {
  if (!event.dataTransfer) return
  dragging.value = !locked.value
  event.dataTransfer.dropEffect = locked.value ? 'none' : 'copy'
}
function dragLeave(event: DragEvent) {
  if (
    !(event.relatedTarget instanceof Node) ||
    !(event.currentTarget as HTMLElement).contains(event.relatedTarget)
  )
    dragging.value = false
}
function drop(event: DragEvent) {
  dragging.value = false
  const transfer = event.dataTransfer
  if (!transfer || locked.value) return
  void loadFiles(() => droppedSources(transfer))
}
async function loadFiles(get: () => Promise<Source[]>) {
  if (locked.value) return
  busy.value = true
  progress.value = ''
  error.value = ''
  let sources: Source[]
  try {
    sources = await get()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '未读到文件，请重新选择。'
    return
  } finally {
    busy.value = false
  }
  if (sources.some(isPdf)) {
    method.value = 'cut'
    queued.value = sources
    return
  }
  return readFiles(sources)
}
function cancelPdf() {
  queued.value = []
  error.value = ''
}
function readFiles(sources: Source[]) {
  return load(async () => {
    if (queued.value.length) {
      await checkLocalReader()
      queued.value = []
    }
    const controller = new AbortController()
    return readBatch(sources, async (file, show) => {
      const skipped = '已停止图片识别，未导入此文件。'
      if (controller.signal.aborted) throw Error(skipped)
      recognizing.value = controller
      try {
        const { recognizePages } = await import('./ocr.ts')
        return await recognizePages(
          [file],
          controller.signal,
          show,
          method.value === 'phone' && extension(file.name) === 'pdf',
        )
      } catch (e) {
        if (controller.signal.aborted) throw Error(skipped)
        throw e
      } finally {
        recognizing.value = undefined
      }
    })
  })
}
const report = shallowRef<Scan[]>([])
const folderMenu = ref(false)
const groups = shallowRef<ReturnType<typeof groupLocal>>([])
const checked = ref<string[]>([])
const category = ref('')
const notice = ref('')
const leaving = ref(false)
const committed = ref(false)
const applied = computed(() => category.value.trim())
const files = ref<HTMLInputElement>(),
  folder = ref<HTMLInputElement>()
const valid = computed(() => report.value.filter((s) => !s.skipped))
const qs = computed(() => valid.value.flatMap((s) => s.questions))
const isDuplicate = (s: Scan) => s.skipped.includes('重复')
const failed = computed(() =>
  report.value.filter((s) => !isDuplicate(s)).reduce((n, s) => n + s.failed, 0),
)
const selected = computed(() => valid.value.filter((s) => checked.value.includes(s.paper.id)))
const full = computed(() => !!valid.value.length && selected.value.length === valid.value.length)
const selectedQuestions = computed(() => selected.value.reduce((n, s) => n + s.questions.length, 0))
const destinations = computed(() => [
  ...new Set(selected.value.map((s) => withCategory(s).paper.subject)),
])
const choices = computed(
  () => new Set(['未分类', ...props.subjects, ...valid.value.map((s) => s.paper.subject)]),
)
const risks = computed(() =>
  selected.value
    .map((s) => ({ scan: s, title: s.paper.title, issues: importIssues(s) }))
    .filter((s) => s.issues.length),
)
const focusIssue = shallowRef<ImportIssue>()
function backFromReview() {
  current.value = -1
  focusIssue.value = undefined
}
function locate(s: Scan, issue: ImportIssue) {
  cancelWarning()
  const index = report.value.indexOf(s)
  const file = s.files?.[0]
  if (!issue.questionId && !issue.blockKey && file && layouts.has(file)) {
    cutAt(index, issue.page)
    return
  }
  focusIssue.value = issue
  current.value = index
}
const guarding = ref(false)
const saveFailure = ref<ReturnType<typeof storageError>>()
const saving = ref(false)
let approved: Scan[] | undefined
const seconds = ref(0)
let waitTimer: number | undefined
function cancelWarning() {
  window.clearInterval(waitTimer)
  guarding.value = false
}
function requestSave() {
  if (busy.value || !selected.value.length || guarding.value) return
  if (!risks.value.length || approved === selected.value) return save()
  leaving.value = false
  guarding.value = true
  seconds.value = 3
  waitTimer = window.setInterval(() => {
    seconds.value = Math.max(0, seconds.value - 1)
    if (!seconds.value) window.clearInterval(waitTimer)
  }, 1000)
}
const current = ref(-1)
const detail = computed(() => report.value[current.value])
const editPanel = ref<InstanceType<typeof ReviewPanel>>()
function canLeave() {
  if (committed.value) return true
  if (saveFailure.value && !busy.value) {
    saveFailure.value = undefined
    return false
  }
  if (cutting.value >= 0) {
    if (editor.value?.canLeave() !== false) cutting.value = -1
    return false
  }
  if (guarding.value && !busy.value) {
    cancelWarning()
    return false
  }
  if (busy.value || editPanel.value?.canLeave() === false) return false
  if (!valid.value.length && !pending.value.length) return true
  leaving.value = true
  return false
}
function fromLibrary(file: File, folder: string) {
  subject.value = folder
  if (isPicture(file.name)) imageMode.value = 'cut'
  return loadFiles(async () => [{ path: file.name, open: async () => file }])
}
defineExpose({ canLeave, fromLibrary })
function toggleAll() {
  checked.value = full.value ? [] : valid.value.map((s) => s.paper.id)
}
function withCategory(s: Scan) {
  return applied.value && !s.skipped && checked.value.includes(s.paper.id)
    ? { ...s, paper: { ...s.paper, subject: applied.value } }
    : s
}
function stageGroup() {
  if (!selected.value.length || !applied.value) return
  notice.value =
    '已将 ' + selected.value.length + ' 套标为「' + applied.value + '」。可继续勾选分组，最后全选导入。'
  report.value = report.value.map(withCategory)
  checked.value = []
  category.value = ''
}
function discard() {
  pending.value = []
  report.value = []
  emit('cancel')
}
async function renameDraft(name: string) {
  report.value = report.value.map((s) =>
    s === detail.value ? { ...s, paper: { ...s.paper, title: name } } : s,
  )
}
async function fix(edit: Correction) {
  const s = detail.value
  const { questions, paper } = correct(s.paper, s.questions, edit)
  corrected.add(paper.id)
  if (s.skipped && !checked.value.includes(paper.id)) checked.value.push(paper.id)
  report.value = report.value.map((row) =>
    row === s ? { ...row, paper, questions, failed: paper.pending?.length || 0, skipped: '' } : row,
  )
}
function status(s: Scan) {
  const details = [s.questions.length + ' 题']
  if (attention(s.paper, s.questions)) details.push(attention(s.paper, s.questions) + ' 待修正')
  if (mismatch(s.paper, s.questions))
    details.push((s.paper.expectedSource || '预计') + ' ' + s.paper.expected + ' 题')
  const noAnswer = s.questions.filter((q) => !q.answer).length
  if (noAnswer) details.push(noAnswer + ' 缺答案')
  const noExplanation = s.questions.filter((q) => !q.explanation).length
  if (noExplanation) details.push(noExplanation + ' 缺解析')
  return details.join(' · ')
}
async function load(get: () => Promise<InputText[]>, reviewed = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  progress.value = ''
  try {
    const data = await get()
    const paths = data.flatMap((item) =>
      item.files && item.files.length > 1 ? item.files.map((f) => f.name) : [item.path],
    )
    sourcePaths.value = [...new Set(paths.map((path) => path.replaceAll('\\', '/')))]
    if (!data.length)
      throw Error('未找到支持的文档、表格或图片。请检查文件夹，或点击「选择文件」重新导入。')
    if (!reviewed && data.some((item) => item.ocr === 'recognized')) {
      scanIndex.value = 0
      pending.value = data
      folderMenu.value = false
      return
    }
    report.value = await scanBatch(
      data.map((item) => ({
        ...item,
        subject:
          subject.value.trim() ||
          (item.prepared && item.subject) ||
          (byFolder.value && /[\\/]/.test(item.path) ? item.subject : autoSubject.value),
      })),
      props.existing,
    )
    pending.value = []
    checked.value = valid.value.map((s) => s.paper.id)
    if (report.value.length === 1 && !isDuplicate(report.value[0])) cutAt(0)
    category.value = ''
    folderMenu.value = false
    notice.value = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取失败，请重新选择文件。'
  } finally {
    busy.value = false
  }
}
function pick(e: Event) {
  const el = e.target as HTMLInputElement
  const list = Array.from(el.files || [])
  if (!list.length) {
    error.value = '浏览器未返回文件。请从本机目录选择，或用「选择文件」多选试卷。'
    return
  }
  void loadFiles(async () => selectionSources(list, el === folder.value, true)).finally(() => {
    el.value = ''
  })
}
async function localFiles(): Promise<Source[]> {
  const headers = { 'X-Shiti-Read': mixed ? 'manifest' : 'txt' }
  const r = await fetch('/local-materials', { headers })
  if (!r.ok) throw Error('本机目录读取失败，请改用电脑文件夹或多选试卷。')
  const entries: Source[] = await r.json()
  return entries.map(({ path, text }) => ({
    path,
    text,
    open: async () => {
      const doc = await fetch('/local-file?path=' + encodeURIComponent(path), { headers })
      if (doc.status === 413) throw Error('文件超过 40 MB，请拆分后再导入。')
      if (!doc.ok) throw Error('未读到该文件，请检查它是否已移动。')
      return new File([await doc.arrayBuffer()], path.split('/').at(-1)!)
    },
  }))
}
async function chooseFolder() {
  if (!local) {
    await browse()
    return
  }
  folderMenu.value = true
  error.value = ''
  busy.value = true
  try {
    groups.value = groupLocal(await localFiles())
  } catch {
    error.value = '无法读取本机目录，仍可以选择电脑上的文件夹。'
  } finally {
    busy.value = false
  }
}
async function browse() {
  error.value = ''
  const picker = (window as Window & { showDirectoryPicker?: PickFolder }).showDirectoryPicker
  if (!picker) {
    folder.value?.click()
    return
  }
  try {
    const dir = await picker.call(window)
    await loadFiles(() => folderSources(dir, true))
  } catch (e) {
    if ((e as Error).name !== 'AbortError') {
      error.value = '当前浏览器没有开放目录读取。可以使用兼容选择器或多选文件。'
    }
  }
}
function backToSources() {
  folderMenu.value = false
  error.value = ''
}
function selectedRows() {
  return selected.value
    .map(withCategory)
    .map((s) => (retain.value || s.questions.some((q) => q.regions) ? s : { ...s, files: undefined }))
}
const downloadNote = ref('')
async function downloadDraft() {
  if (busy.value || !selected.value.length) return
  busy.value = true
  downloadNote.value = ''
  try {
    const blob = await draftFile(selectedRows())
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = '拾题-导入草稿-' + Date.now() + '.shiti'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    downloadNote.value = '请确认草稿已下载。下次在「导入试卷」选择 .shiti 文件即可接着预览。'
  } catch {
    downloadNote.value = '草稿下载失败，请保留本页。文字卷可取消保存原件后再试。'
  } finally {
    busy.value = false
  }
}
async function save() {
  if (busy.value || !selected.value.length || (guarding.value && seconds.value > 0)) return
  if (guarding.value) approved = selected.value
  cancelWarning()
  const rows = selectedRows()
  saving.value = true
  saveFailure.value = undefined
  const count = selectedQuestions.value
  leaving.value = false
  busy.value = true
  error.value = ''
  try {
    await saveScans(rows)
    committed.value = true
    const subjects = new Set(rows.map((s) => s.paper.subject))
    const prefix = subjects.size === 1 ? '「' + rows[0].paper.subject + '」' : ''
    emit(
      'done',
      prefix + '已导入 ' + rows.length + ' 套试卷，共 ' + count + ' 道题',
      singleCut.value && openReading.value ? rows[0].paper.id : undefined,
    )
  } catch (e) {
    saveFailure.value = storageError(e)
    downloadNote.value = ''
  } finally {
    saving.value = false
    busy.value = false
  }
}
function resetReport() {
  approved = undefined
  focusIssue.value = undefined
  saveFailure.value = undefined
  downloadNote.value = ''
  layouts.clear()
  corrected.clear()
  cutting.value = -1
  activeCut.value = undefined
  pending.value = []
  report.value = []
  sourcePaths.value = []
  error.value = ''
  subject.value = ''
  method.value = 'cut'
  imageMode.value = 'text'
  checked.value = []
  category.value = ''
  notice.value = ''
  leaving.value = false
  current.value = -1
  groups.value = []
}
</script>
<template>
  <OriginalReader v-if="originals.length" :files="originals" @back="originals = []" />
  <CutEditor
    v-else-if="cutting >= 0 && activeCut"
    ref="editor"
    :layout="activeCut"
    :initial-page="targetPage"
    :file="report[cutting].files![0]"
    :name="report[cutting].paper.title"
    @back="cutting = -1"
    @apply="finishCuts"
  />
  <section v-else-if="queued.length" class="stack pdf-step" aria-labelledby="pdf-heading">
    <h2 id="pdf-heading">检测到 {{ pdfCount }} 份 PDF</h2>
    <div class="source-files" aria-label="本次选择的文件">
      <div v-for="(src, i) in queued" :key="i"><FileText />{{ src.path }}</div>
    </div>
    <p>
      默认按原图切题，保留公式、插图和排版。你可以在预览里调整切分范围，再确认导入。<template
        v-if="queued.length > pdfCount"
        >本批其余 {{ queued.length - pdfCount }} 个文件照常处理。</template
      >
    </p>
    <div class="pdf-options" role="radiogroup" aria-label="PDF 处理方式">
      <label
        ><input type="radio" v-model="method" value="cut" name="pdf-mode" /><span
          ><b>按原图切题</b><small>自动定位题目，未定位的部分可手动框选。原文件保存在本机。</small></span
        ></label
      >
      <label
        ><input type="radio" v-model="method" value="text" name="pdf-mode" /><span
          ><b>提取可编辑文字</b
          ><small>适合文字版试卷或带答案的试卷。没有文字层时使用本机 OCR。</small></span
        ></label
      >
      <label
        ><input type="radio" v-model="method" value="phone" name="pdf-mode" /><span
          ><b>手机截图卷 · 一页一题</b
          ><small>识别为文字，过滤界面按钮，按选项框和字母顺序整理。</small></span
        ></label
      >
    </div>
    <p v-if="error" class="warning" role="alert">{{ error }}</p>
    <div class="split wrap">
      <button class="link" :disabled="busy" @click="cancelPdf"><ArrowLeft />取消，重新选择</button>
      <button class="primary" :disabled="busy" @click="readFiles(queued)">
        {{ busy ? '正在连接…' : error ? '重试' : method === 'cut' ? '确认切题' : '开始提取文字'
        }}<ChevronRight />
      </button>
    </div>
  </section>
  <section v-else-if="saving" class="stack leave-import" role="status">
    <h2>正在保存 {{ selectedQuestions }} 道题</h2>
    <p>正在写入当前浏览器的本地题库，请保留此页。</p>
  </section>
  <section v-else-if="saveFailure" class="stack leave-import storage-issue" role="alert">
    <h2>保存未完成，预览仍在</h2>
    <p>{{ saveFailure.message }}</p>
    <p class="muted">
      本批 {{ selectedQuestions }} 道题和手动修改仍在此页。可直接重试，关闭或刷新前请先下载草稿。
    </p>
    <label
      v-if="
        saveFailure.details.includes('QuotaExceeded') &&
        selected.some((s) => s.files?.length && !s.questions.some((q) => q.regions))
      "
    >
      <input type="checkbox" v-model="retain" :disabled="busy" /> 同时保存文字卷原件（取消可减少占用）
    </label>
    <details v-if="saveFailure.details">
      <summary>查看错误详情</summary>
      <small>{{ saveFailure.details }}</small>
    </details>
    <div class="row wrap">
      <button class="primary" :disabled="busy" @click="save">重试保存</button>
      <button class="btn" :disabled="busy" @click="downloadDraft"><FileDown />下载草稿</button>
      <button class="link" :disabled="busy" @click="saveFailure = undefined">返回预览</button>
    </div>
    <small v-if="downloadNote" role="status">{{ downloadNote }}</small>
    <small v-else
      >草稿按当前选项打包，仅包含本批试卷，所附原件未经脱敏。可在「导入试卷」重新打开。</small
    >
  </section>
  <section
    v-else-if="guarding"
    class="stack leave-import"
    role="alertdialog"
    aria-labelledby="warning-title"
  >
    <h2 id="warning-title">有 {{ risks.length }} 套试卷建议核对</h2>
    <p>点击提示可核对试卷。继续导入会保留当前内容，未识别的题目可在详情中补录。</p>
    <div class="warning-list">
      <div v-for="(risk, i) in risks" :key="i">
        <b>{{ risk.title }}</b>
        <button
          v-for="(issue, j) in risk.issues"
          :key="j"
          class="issue-link"
          @click="locate(risk.scan, issue)"
        >
          <span>{{ issue.message }}</span><ChevronRight />
        </button>
      </div>
    </div>
    <div class="split wrap">
      <button class="primary" @click="cancelWarning">返回核对</button>
      <button class="btn" :disabled="seconds > 0 || busy" @click="save">
        仍然导入{{ seconds ? '（' + seconds + ' 秒）' : '' }}
      </button>
    </div>
  </section>
  <section v-else-if="leaving" class="stack leave-import">
    <h2>试卷还没有导入</h2>
    <p v-if="pending.length">这批文件还在核对中。放弃后，识别结果和你改过的文字都会丢失。</p>
    <p v-else>
      已选 {{ selected.length }} 套，共
      {{ selectedQuestions }} 题。放弃后，本次预览中的分科和修正都会丢失。
    </p>
    <div class="row wrap">
      <button class="primary" v-if="selected.length" @click="requestSave">
        导入所选 {{ selected.length }} 套
      </button>
      <button class="btn" @click="leaving = false">
        {{ pending.length ? '继续核对' : '继续预览' }}
      </button>
      <button class="link warning" @click="discard">放弃导入</button>
    </div>
  </section>
  <ReviewPanel
    v-else-if="detail"
    ref="editPanel"
    :original-file="detail.files?.[0]"
    :paper="withCategory(detail).paper"
    :selected-id="focusIssue?.questionId"
    :block-key="focusIssue?.blockKey"
    :questions="detail.questions"
    :raw-text="detail.rawText"
    :commit="fix"
    :rename="renameDraft"
    preview
    @back="backFromReview"
  />
  <template v-else>
    <h2>{{ report.length ? '导入预览' : pending.length ? '核对识别文字' : '导入题库' }}</h2>
    <section class="ocr-review" v-if="pending.length">
      <p>
        本批共 {{ sourcePaths.length }} 个文件，其中
        {{ scans.length }} 份使用了图片识别。请核对题号、选项和公式，再一起预览。
      </p>
      <select v-if="scans.length > 1" aria-label="切换识别文件" v-model="scanIndex" :disabled="busy">
        <option v-for="(doc, i) in scans" :key="i" :value="i">{{ i + 1 }}. {{ doc.path }}</option>
      </select>
      <b v-else>{{ scans[0].path }}</b>
      <template v-for="info in [scans[scanIndex].recognition]" :key="scanIndex">
        <div v-if="info" class="clean-summary">
          <b>{{ info.single ? '按一页一题整理' : '按文档整理' }} · {{ info.pages }} 页</b>
          <p v-if="info.groups">
            检测到 {{ info.groups }} 组独立编号的试题，已按页码连续编号。可在下方对照原题号。
          </p>
          <p>
            <template v-if="info.framed">已按选项框整理 {{ info.framed }} 页。</template>已过滤
            {{ info.removed }} 处界面杂字，{{
              info.masked
                ? '扫描内容已做基础脱敏，移除 ' + info.masked + ' 处标注的个人信息'
                : '未检测到带标签的个人信息'
            }}。请核对遗漏与隐私信息。
          </p>
          <p class="warning" v-if="info.alerts.length">
            {{ info.alerts.slice(0, 3).join('。')
            }}{{ info.alerts.length > 3 ? ' 等 ' + info.alerts.length + ' 项' : '' }}
          </p>
          <details>
            <summary>对照清理前的文字（仅本次可见）</summary>
            <pre>{{ info.original }}</pre>
          </details>
        </div>
      </template>
      <small v-for="msg in scans[scanIndex].warnings?.slice(1)" :key="msg" class="warning">{{
        msg
      }}</small>
      <textarea
        rows="10"
        aria-label="核对识别文字"
        v-model="scans[scanIndex].text"
        @input="lastChange = undefined"
        :disabled="busy"
      ></textarea>
      <details class="ocr-replace" :key="scanIndex">
        <summary>批量纠字</summary>
        <div class="replace-fields">
          <input v-model="typo" aria-label="查找错字" placeholder="查找错字" :disabled="busy" />
          <input v-model="replacement" aria-label="替换为" placeholder="替换为" :disabled="busy" />
          <button
            class="btn"
            :disabled="busy || !matches || !replacement.trim() || replacement === typo"
            @click="replaceTypos"
          >
            替换 {{ matches }} 处
          </button>
        </div>
        <div class="split wrap" role="status">
          <small v-if="lastChange"
            >本次已替换 {{ lastChange.count }} 处，仅修改当前文件的识别文字。</small
          >
          <small v-else>只替换当前文件的识别文字，原件保持不变。</small>
          <button v-if="lastChange" class="link" :disabled="busy" @click="undoTypos">撤销替换</button>
        </div>
      </details>
      <div class="split wrap">
        <button class="link" @click="resetReport" :disabled="busy"><ArrowLeft />重新选择</button>
        <button class="primary" @click="load(async () => toRaw(pending), true)" :disabled="busy">
          预览全部试题<ChevronRight />
        </button>
      </div>
    </section>
    <template v-else-if="!report.length">
      <template v-if="!folderMenu">
        <details class="import-extras">
          <summary>更多导入方式</summary>
          <div class="stack">
            <input
              ref="originalInput"
              type="file"
              aria-label="打开原件"
              hidden
              multiple
              accept=".pdf,.png,.jpeg,.jpg,.webp"
              @change="viewOriginal"
            />
            <div class="import-links">
              <button
                @click="originalInput?.click()"
                :disabled="locked"
                title="直接阅读 PDF 或图片，不做识别和入库"
              >
                <BookOpen />原件阅读
              </button>
              <button @click="toggleInput('paste')" :aria-pressed="paste" :disabled="locked">
                <ClipboardPaste />粘贴文本
              </button>
              <button @click="toggleInput('ocr')" :aria-pressed="ocr" :disabled="locked">
                <ScanText />图片识题
              </button>
              <a :href="csvTemplate" download="拾题-题库模板.csv"><FileDown />表格模板</a>
            </div>
            <button v-if="local" class="wide local" @click="loadFiles(localFiles)" :disabled="locked">
              <FolderOpen />读取本机「计算复习资料」 · {{ local }} 个{{ mixed ? '文件' : ' TXT' }}
              <ChevronRight />
            </button>
            <OcrPanel
              v-model:running="manualOcr"
              v-if="ocr"
              @pdf="(files) => loadFiles(async () => selectionSources(files, false, true))"
              :busy="busy"
              @preview="(doc) => load(async () => [doc])"
            />
            <template v-if="paste">
              <textarea
                v-model="text"
                rows="8"
                :placeholder="'试卷标题\n1.单选题 (1分)\n题干\nA. 选项一\nB. 选项二\n正确答案：B'"
              ></textarea>
              <button
                class="primary wide"
                :disabled="busy || !text.trim()"
                @click="load(async () => [{ path: '粘贴试卷.txt', text, pasted: true }])"
              >
                识别试题
              </button>
            </template>

            <label class="split wrap"
              >单张图片
              <select v-model="imageMode" :disabled="locked" aria-label="试卷处理">
                <option value="text">识别文字</option>
                <option value="cut">原图框选</option>
              </select>
            </label>
          </div>
        </details>
        <div class="import-subject field">
          <div class="split wrap">
            <label for="import-subject"><strong>科目名称</strong></label>
            <label class="row">
              <input type="checkbox" v-model="byFolder" :disabled="locked || !!subject.trim()" />
              按文件夹名称分科
            </label>
          </div>
          <input
            id="import-subject"
            v-model="subject"
            :disabled="locked"
            list="initial-subjects"
            :placeholder="
              byFolder ? '按文件夹分科，输入名称可统一指定' : '输入或选择科目，例如「大学物理」'
            "
          />
          <datalist id="initial-subjects">
            <option value="未分类" />
            <option v-for="v in subjects" :key="v" :value="v" />
          </datalist>
          <small v-if="!subject.trim()">
            {{ byFolder ? '按所在文件夹分科，单独选择的文件归入' : '留空时本批默认归入' }}「{{
              autoSubject
            }}」，预览时可修改。
          </small>
        </div>
        <div
          class="drop-zone"
          :class="{ dragging }"
          :aria-busy="locked"
          @dragover.prevent="dragOver"
          @dragleave="dragLeave"
          @drop.prevent="drop"
        >
          <div class="drop-mark"><Upload /></div>
          <strong>{{ dragging ? '松开即可读取' : '把文件或文件夹拖到这里' }}</strong>
          <span class="format-list"
            >PDF · Word（DOCX） · PPTX · TXT · MD<br />Excel（XLSX） · CSV · JPG / JPEG · PNG · WebP ·
            拾题草稿（.shiti）</span
          >
          <div class="row">
            <button class="primary" @click="files?.click()" :disabled="locked">
              <FileText />选择文件
            </button>
            <button class="btn" @click="chooseFolder" :disabled="locked">
              <FolderOpen />选择文件夹
            </button>
          </div>
          <small>可混合导入 · 单个文件 ≤ 40 MB · 仅在本机处理</small>
        </div>
      </template>
      <template v-else>
        <button class="link review-back" :disabled="busy" @click="backToSources">
          <ArrowLeft />返回导入方式
        </button>
        <p class="muted">选择「计算复习资料」下的一个文件夹，或浏览电脑上的其他目录。</p>
        <div class="folder-options">
          <button
            v-for="group in groups"
            :key="group.name"
            class="local wide"
            :disabled="busy"
            @click="loadFiles(async () => group.files)"
          >
            <FolderOpen /><b>{{ group.name }}</b
            ><span>{{ describeGroup(group.files) }}</span
            ><ChevronRight />
          </button>
        </div>
        <div class="row wrap">
          <button class="btn" @click="browse" :disabled="busy"><FolderOpen />浏览电脑上的文件夹</button>
          <button class="btn" @click="files?.click()" :disabled="busy"><FileText />选择文件</button>
        </div>
      </template>
      <input ref="files" type="file" :accept="importAccept" multiple hidden @change="pick" />
      <input ref="folder" type="file" webkitdirectory="" directory="" multiple hidden @change="pick" />
      <button v-if="error && error.includes('目录读取')" class="link" @click="folder?.click()">
        使用兼容文件夹选择器
      </button>
    </template>
    <template v-else>
      <div class="preview-head split wrap">
        <span>来源 · {{ sourcePaths.length }} 个文件 · 跳过 {{ report.length - valid.length }} 份</span>
        <button class="link" @click="resetReport" :disabled="busy"><ArrowLeft />重新选择</button>
      </div>
      <div class="source-files" aria-label="导入来源">
        <div v-for="path in sourcePaths" :key="path"><FileText />{{ path }}</div>
      </div>
      <div class="report">
        <div>
          <b>{{ valid.length }}</b>套可录入
        </div>
        <div>
          <b>{{ qs.length }}</b>题已定位
        </div>
        <div>
          <b>{{ qs.filter((q) => !q.answer).length }}</b>题缺答案
        </div>
        <div>
          <b>{{ qs.filter((q) => !q.explanation).length }}</b>题缺解析
        </div>
        <div>
          <b>{{ failed }}</b>题未识别
        </div>
      </div>
      <div v-if="report.some((s) => s.files?.length && !isDuplicate(s))" class="stack">
        <div
          v-for="(s, index) in report"
          :key="index"
          v-show="s.files?.[0] && layouts.has(s.files[0]) && !isDuplicate(s)"
          class="split wrap"
        >
          <span>
            {{ s.paper.title }} · {{ s.questions.length }} 题
            <span
              v-if="!s.questions.length && s.files?.[0] && layouts.get(s.files[0])?.skipReason"
              class="warning"
            >
              · 笔迹较多，建议换用干净原卷
            </span>
            <small v-if="s.files?.[0]">{{ sectionSummary(layouts.get(s.files[0])) }}</small>
          </span>
          <button class="btn" @click="cutAt(index)">对照原卷与调整切题</button>
        </div>
        <small v-if="report.some((s) => s.questions.some((q) => q.regions))"
          >原卷切题会保存未经脱敏的原件。图中答案不会自动隐藏。请先调整分割，再到详情补充答案，重新切题会重建本卷题目。</small
        >
        <label v-if="singleCut" class="row"
          ><input type="checkbox" v-model="openReading" />导入后直接进入阅读模式，可对照原页</label
        >
        <label
          v-if="valid.some((s) => s.files?.length && !s.questions.some((q) => q.regions))"
          class="row"
          ><input type="checkbox" v-model="retain" />将文字卷原件保存到资料库（未经脱敏）</label
        >
      </div>
      <small v-if="failed || report.length !== valid.length"
        >未识别题数只统计检测到的残缺题。读不出正文的文件单独列在下方。</small
      >
      <details v-if="showingWarnings.length" class="read-notes" :open="showingWarnings.length === 1">
        <summary><TriangleAlert :size="16" />{{ showingWarnings.length }} 份资料需要对照原件</summary>
        <p v-for="(s, i) in showingWarnings" :key="i">
          {{ s.paper.file }} · {{ s.warnings?.join(' ') }}
        </p>
      </details>
      <template v-if="valid.length">
        <div class="import-controls">
          <div class="split wrap import-destination">
            <strong>
              <FolderInput />归入科目 ·
              {{
                destinations.length === 1
                  ? destinations[0]
                  : destinations.length
                    ? destinations.length + ' 个科目'
                    : '尚未勾选试卷'
              }}
            </strong>
            <button
              v-if="rootFolder && selected.length"
              class="link detail-link"
              :disabled="busy || (destinations.length === 1 && destinations[0] === rootFolder)"
              @click="category = rootFolder"
            >
              用文件夹名「{{ rootFolder }}」作科目
            </button>
          </div>
          <div class="batch-tools">
            <label
              ><input
                type="checkbox"
                :checked="full"
                :indeterminate="checked.length > 0 && !full"
                :disabled="busy"
                @change="toggleAll"
              />
              全选 <small>{{ selected.length }} / {{ valid.length }}</small></label
            >
            <input
              list="subjects"
              aria-label="批量指定科目"
              v-model="category"
              :disabled="busy"
              placeholder="输入或选择科目，修改已勾选试卷的归属"
              @keydown.enter.prevent="!$event.isComposing && requestSave()"
            />
            <datalist id="subjects"><option v-for="c in choices" :key="c" :value="c" /></datalist>
            <button
              class="primary import-submit"
              @click="requestSave"
              :disabled="busy || !selected.length"
            >
              <FolderInput />{{
                busy
                  ? '正在导入…'
                  : applied
                    ? '分科并导入 ' + selected.length + ' 套'
                    : '确认导入 ' + selectedQuestions + ' 题'
              }}
            </button>
          </div>
          <div class="split wrap">
            <small
              >仅导入已勾选的 {{ selected.length }} 套 · {{ selectedQuestions }} 题。{{
                applied ? '清空输入框可撤销本次指定。' : '可在「查看详情」中修改试卷名称。'
              }}</small
            >
            <button
              v-if="!full && selected.length && applied"
              class="link detail-link"
              @click="stageGroup"
              :disabled="busy"
            >
              仅设置这组，继续分科
            </button>
          </div>
          <small v-if="notice" class="notice" role="status"><Check />{{ notice }}</small>
          <p v-if="error" class="warning" role="alert">{{ error }}</p>
        </div>
        <div class="batch-list import-list">
          <div v-for="s in valid" :key="s.paper.id" class="batch-row">
            <label class="batch-check"
              ><input
                type="checkbox"
                :value="s.paper.id"
                v-model="checked"
                :aria-label="'选择 ' + s.paper.title"
                :disabled="busy"
              />
              <span
                ><b>{{ s.paper.title }}</b
                ><small>{{ s.paper.file }}</small></span
              >
            </label>
            <span
              :class="
                attention(s.paper, s.questions) || mismatch(s.paper, s.questions) ? 'warning' : 'muted'
              "
              >{{ status(s) }}</span
            >
            <span class="subject-tag">{{ withCategory(s).paper.subject }}</span>
            <button
              class="link detail-link"
              :disabled="busy"
              :aria-label="s.paper.title + ' 查看详情'"
              @click="current = report.indexOf(s)"
            >
              查看详情<ChevronRight />
            </button>
          </div>
        </div>
      </template>
      <div v-if="report.length > valid.length" class="skips">
        <b>暂不导入</b>
        <template v-for="(s, i) in report" :key="i">
          <div class="split fileline wrap" v-if="s.skipped">
            <span class="warning"
              ><TriangleAlert :size="14" />
              {{
                extension(s.paper.file) === 'xlsx' && s.paper.title.includes(' · ')
                  ? s.paper.title
                  : s.paper.file
              }}
              · {{ s.skipped }}</span
            >
            <button
              v-if="!isDuplicate(s) && !s.unreadable"
              :disabled="busy"
              class="link detail-link"
              @click="current = i"
            >
              查看详情<ChevronRight />
            </button>
          </div>
        </template>
      </div>
    </template>
    <p v-if="busy && !report.length" class="reading-progress" role="status">
      {{ progress ? '正在读取 ' + progress : '正在读取本机资料…' }}
    </p>
    <button v-if="recognizing" class="btn" @click="recognizing?.abort()">
      停止图片识别，保留其他文件
    </button>
    <p v-if="error && !report.length" class="warning" role="alert">{{ error }}</p>
  </template>
</template>
<style scoped>
.source-files {
  max-height: min(16dvh, 132px);
  overflow: auto;
  border-left: 3px solid var(--green);
  padding-left: 12px;
}
.source-files > div,
.import-destination strong {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-wrap: anywhere;
  font-weight: 600;
}
.source-files svg,
.import-destination svg {
  flex: none;
  color: var(--green);
}
.import-destination .link {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.import-subject strong,
.import-destination strong {
  font-size: 16px;
}
</style>
