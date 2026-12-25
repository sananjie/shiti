<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import {
  ArrowUpRight,
  BookOpen,
  FileText,
  FolderOpen,
  FolderPlus,
  Link2,
  Pin,
  Search,
  Upload,
} from 'lucide-vue-next'
import { archive, db } from './db.ts'
import { attach, sizeLabel } from './materials.ts'
import type { Material, Paper } from './model.ts'
import PaperOriginal from './PaperOriginal.vue'

const props = defineProps<{ papers: Paper[] }>()
const emit = defineEmits<{ read: [paper: Paper]; convert: [file: File, subject: string] }>()
const items = shallowRef<Material[]>([])
const fileInput = ref<HTMLInputElement>()
const directory = ref<HTMLInputElement>()
const query = ref(''),
  folder = ref(''),
  mode = ref('全部')
const selected = ref(''),
  editing = ref(''),
  adding = ref(false)
const title = ref(''),
  subject = ref(''),
  tags = ref(''),
  link = ref('')
const busy = ref(false),
  message = ref(''),
  error = ref('')
const byFile = computed(() => {
  const map = new Map<string, Paper[]>()
  for (const p of props.papers) {
    for (const id of new Set(p.originals)) {
      const list = map.get(id) || []
      list.push(p)
      map.set(id, list)
    }
  }
  return map
})
const folders = computed(() => {
  const set = new Set(props.papers.map((p) => p.subject))
  for (const m of items.value) {
    const parts = m.subject.split('/')
    parts.forEach((_, i) => set.add(parts.slice(0, i + 1).join('/')))
  }
  return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh'))
})
const visible = computed(() => {
  const term = query.value.trim().toLowerCase()
  return items.value
    .filter((m) => {
      if (!!m.trashed !== (mode.value === '回收站')) return false
      const papers = byFile.value.get(m.id) || []
      if (mode.value === '试卷原件' && !papers.length) return false
      if (mode.value === '独立文件' && (!m.name || papers.length)) return false
      if (mode.value === '链接' && !m.link) return false
      if (mode.value === '最近' && !m.accessed) return false
      if (
        folder.value &&
        ![m.subject, ...papers.map((p) => p.subject)].some(
          (s) => s === folder.value || s.startsWith(folder.value + '/'),
        )
      )
        return false
      return (
        !term ||
        [
          m.name,
          m.title,
          m.tags,
          m.link,
          m.subject,
          m.body,
          ...Object.values(m.notes || {}),
          ...papers.flatMap((p) => [p.title, p.subject, p.file]),
        ]
          .join(' ')
          .toLowerCase()
          .includes(term)
      )
    })
    .sort((a, b) =>
      mode.value === '最近'
        ? (b.accessed || 0) - (a.accessed || 0)
        : Number(!!b.pinned) - Number(!!a.pinned) || b.added - a.added,
    )
})

// List only file metadata. Original bytes are loaded when a user opens a file.
async function load() {
  try {
    items.value = (await db.materials.toArray()).filter((m) => m.name || m.link)
    if (!folders.value.includes(folder.value)) folder.value = ''
  } catch {
    error.value = '暂时无法读取资料库，请重新打开。'
  }
}
onMounted(load)
function resetFilters() {
  folder.value = query.value = ''
  mode.value = '全部'
}
function back() {
  selected.value = ''
  void load()
}
async function add(files: File[]) {
  if (busy.value || !files.length) return
  busy.value = true
  error.value = message.value = ''
  let added = 0
  const failed: string[] = []
  try {
    for (const f of files) {
      const path = f.webkitRelativePath?.split('/').slice(0, -1).join('/')
      try {
        const entry = await attach(f, path || folder.value, '文件')
        added += await archive([entry])
      } catch (e) {
        failed.push(e instanceof Error ? e.message : f.name)
      }
    }
    resetFilters()
    await load()
    message.value =
      '新增 ' + added + ' 份，已有或已恢复 ' + (files.length - added - failed.length) + ' 份'
    if (failed.length) error.value = failed.length + ' 份未保存。' + failed.slice(0, 3).join('、')
  } finally {
    busy.value = false
  }
}
function pick(event: Event) {
  const input = event.target as HTMLInputElement
  void add(Array.from(input.files || []))
  input.value = ''
}
function edit(m?: Material) {
  editing.value = m?.id || ''
  adding.value = !m
  title.value = m?.title || ''
  subject.value = m?.subject || folder.value
  tags.value = m?.tags || ''
  link.value = m?.link || ''
  error.value = message.value = ''
}
async function change(id: string, patch: Partial<Material>) {
  error.value = message.value = ''
  try {
    if (!(await db.materials.update(id, patch))) throw Error()
    editing.value = ''
    await load()
  } catch {
    error.value = '未能保存更改，请重新打开资料库。'
  }
}
async function save() {
  const fields = {
    title: title.value.trim(),
    subject: subject.value.trim() || '未分类',
    tags: tags.value.trim(),
  }
  if (!adding.value) return change(editing.value, fields)
  if (!URL.canParse(link.value.trim()) || !/^https?:\/\//i.test(link.value.trim())) {
    error.value = '请填写完整的 HTTP 或 HTTPS 网址。'
    return
  }
  try {
    const url = new URL(link.value.trim())
    if (!fields.title) fields.title = url.hostname
    await db.materials.add({
      ...fields,
      id: crypto.randomUUID(),
      link: url.href,
      name: '',
      size: 0,
      category: '链接',
      added: Date.now(),
    })
    adding.value = false
    resetFilters()
    await load()
  } catch {
    error.value = '链接保存失败，请重试。'
  }
}
</script>
<template>
  <section v-if="selected" class="stack materials">
    <PaperOriginal
      :key="selected"
      :id="selected"
      library
      @back="back"
      @convert="(file, subject) => emit('convert', file, subject)"
    >
      <div class="row wrap" v-if="byFile.has(selected)">
        <small>关联试卷</small>
        <button v-for="p in byFile.get(selected)" :key="p.id" class="link" @click="emit('read', p)">
          <BookOpen />{{ p.title }}
        </button>
      </div>
    </PaperOriginal>
  </section>
  <section
    v-else
    class="materials"
    @dragover.prevent
    @drop.prevent="add(Array.from($event.dataTransfer?.files || []))"
  >
    <div class="heading wrap">
      <h1>
        资料库 <small>{{ visible.length }} 项</small>
      </h1>
      <div class="row wrap">
        <button class="link" :disabled="busy" @click="edit()"><Link2 />收链接</button>
        <button class="btn" :disabled="busy" @click="directory?.click()">
          <FolderPlus />保存文件夹
        </button>
        <button class="primary" :disabled="busy" @click="fileInput?.click()">
          <Upload />{{ busy ? '保存中…' : '存文件' }}
        </button>
        <input type="file" multiple hidden ref="fileInput" aria-label="保存资料" @change="pick" />
        <input
          type="file"
          multiple
          hidden
          webkitdirectory
          ref="directory"
          aria-label="保存资料文件夹"
          @change="pick"
        />
      </div>
    </div>
    <div class="split wrap toolbar">
      <div class="segments wrap">
        <button
          v-for="key in ['全部', '试卷原件', '独立文件', '最近', '链接', '回收站']"
          :key="key"
          :class="{ active: key === mode }"
          @click="mode = key"
        >
          {{ key }}
        </button>
      </div>
      <div class="row wrap">
        <select v-model="folder" aria-label="筛选资料科目">
          <option value="">全部科目</option>
          <option v-for="f in folders" :key="f">{{ f }}</option>
        </select>
        <div class="search">
          <Search /><input
            type="search"
            v-model="query"
            placeholder="搜索文件名、试卷或标签"
            aria-label="搜索资料库"
          />
        </div>
      </div>
    </div>
    <form class="panel stack info" v-if="editing || adding" @submit.prevent="save">
      <label v-if="adding" class="field"
        >网址<input v-model="link" placeholder="https://" required type="url"
      /></label>
      <div class="row wrap fields">
        <label class="field"
          >名称<input class="resource-title" v-model="title" :required="!adding"
        /></label>
        <label class="field"
          >科目或目录<input v-model="subject" list="source-folders" placeholder="未分类"
        /></label>
        <datalist id="source-folders"><option v-for="f in folders" :key="f" :value="f" /></datalist>
        <label class="field">标签<input v-model="tags" placeholder="期末、真题" /></label>
      </div>
      <div class="row">
        <button class="primary" :disabled="!adding && !title.trim()">保存</button>
        <button
          class="btn"
          type="button"
          @click="
            () => {
              adding = false
              editing = ''
            }
          "
        >
          取消
        </button>
      </div>
    </form>
    <p role="status" v-if="message">{{ message }}</p>
    <p class="warning" role="alert" v-if="error">{{ error }}</p>
    <div v-if="!visible.length" class="empty">
      <FolderOpen />
      <h2>{{ items.length ? '没有匹配的资料' : '还没有源文件' }}</h2>
      <p>导入试卷时保留的原件会出现在这里。也可拖入文件单独保存，每份最大 40 MB。</p>
      <button class="btn" v-if="mode !== '全部' || query || folder" @click="resetFilters">
        查看全部
      </button>
    </div>
    <div v-else class="panel files">
      <article class="split wrap" v-for="m in visible" :key="m.id">
        <div class="row item">
          <span class="file-icon"><FileText v-if="m.name" /><Link2 v-else /></span>
          <div class="meta">
            <button v-if="m.name" class="asset-open" @click="selected = m.id">
              {{ m.title || m.name }}
            </button>
            <a
              v-else
              class="asset-open"
              :href="m.link"
              target="_blank"
              rel="noopener noreferrer"
              @click="change(m.id, { accessed: Date.now() })"
              >{{ m.title }} <ArrowUpRight :size="14"
            /></a>
            <small>{{ m.name || m.link }}{{ m.name ? ' · ' + sizeLabel(m.size) : '' }}</small>
            <small v-if="m.tags || m.body">{{ m.tags }} {{ m.body }}</small>
          </div>
        </div>
        <div class="meta source">
          <span>{{ m.subject }}</span>
          <small>{{
            byFile.get(m.id)?.length
              ? '关联 ' + byFile.get(m.id)!.length + ' 套试卷'
              : m.name
                ? '独立文件'
                : '链接'
          }}</small>
        </div>
        <div class="row actions">
          <template v-if="!m.trashed">
            <button class="link" :aria-pressed="!!m.pinned" @click="change(m.id, { pinned: !m.pinned })">
              <Pin />{{ m.pinned ? '取消置顶' : '置顶' }}
            </button>
            <button class="link" @click="edit(m)">编辑</button>
            <button v-if="!byFile.has(m.id)" class="link" @click="change(m.id, { trashed: Date.now() })">
              移入回收站
            </button>
            <button v-else class="soft" @click="selected = m.id">查看原件</button>
          </template>
          <button v-else class="soft" @click="change(m.id, { trashed: undefined })">恢复</button>
        </div>
      </article>
    </div>
  </section>
</template>
<style scoped>
.toolbar,
.info,
.materials > p {
  margin: 0 0 16px;
}
.toolbar select {
  max-width: 180px;
}
.fields label {
  flex: 1 1 170px;
  min-width: 0;
}
.files {
  padding: 0 20px;
}
.files article {
  padding: 16px 0;
  gap: 14px;
}
.files article + article {
  border-top: 1px solid var(--line);
}
.item {
  flex: 2 1 300px;
  min-width: 0;
}
.file-icon {
  display: grid;
  place-items: center;
  flex: none;
  background: var(--mint);
  color: var(--green);
  width: 38px;
  height: 38px;
  border-radius: var(--radius);
}
.file-icon svg {
  width: 19px;
  height: 19px;
}
.meta {
  display: grid;
  min-width: 0;
  gap: 2px;
  overflow-wrap: anywhere;
}
.meta small {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
.source {
  font-size: 14px;
  flex: 1 1 140px;
}
.asset-open {
  text-align: left;
  justify-self: start;
  min-width: 0;
  overflow-wrap: anywhere;
  color: inherit;
  font-weight: 600;
  text-decoration: none;
}
.asset-open:hover,
.link[aria-pressed='true'] {
  color: var(--green);
  text-decoration: underline;
}
.actions {
  flex-wrap: wrap;
  gap: 15px;
}
.actions button {
  font-size: 13px;
}
.actions .soft {
  min-width: 82px;
  min-height: 34px;
  padding: 6px 12px;
}
@media (max-width: 620px) {
  .files {
    padding: 0 13px;
  }
  .actions {
    width: 100%;
  }
  .source {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
  }
}
</style>
