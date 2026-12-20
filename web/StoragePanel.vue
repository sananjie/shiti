<script setup lang="ts">
import { computed, ref, shallowRef, onMounted } from 'vue'
import { Download, Upload, Database, Trash2, TriangleAlert } from 'lucide-vue-next'
import { fullBackup, readBackup, type Backup } from './backup.ts'
import { db, restore, clearAllData, type Snapshot } from './db.ts'
import { workspace, workspaceName } from './workspace.ts'
import { saveState, saveError, flushFiles } from './fileWorkspace.ts'
import { clearPreferences } from './preferences.ts'
const props = defineProps<{ data: Snapshot }>()
const emit = defineEmits<{ done: [text: string]; cleared: [text: string] }>()
const input = ref<HTMLInputElement>(),
  incoming = shallowRef<Backup>(),
  error = ref(''),
  busy = ref(false)
const clearing = ref(false)
const confirmation = ref('')
defineExpose({ busy })
function toggleClear(show: boolean) {
  clearing.value = show
  error.value = ''
  confirmation.value = ''
  incoming.value = undefined
}
async function clearLocal() {
  if (busy.value || !clearing.value || confirmation.value.trim() !== '清除') return
  busy.value = true
  try {
    await clearAllData()
    if (workspace !== 'original') {
      await flushFiles()
      busy.value = false
      emit(
        'done',
        saveState.value === 'failed'
          ? '本页已清空，备用文件尚未更新'
          : '已清空' + workspaceName + '，未改动原题库',
      )
      return
    }
    const reset = clearPreferences()
    busy.value = false
    emit(
      'cleared',
      reset ? '已清除当前浏览器中的拾题数据和偏好' : '已清除题库和记录，浏览器限制了偏好重置',
    )
  } catch {
    error.value = '清除失败，已保留原题库与练习记录。'
  } finally {
    busy.value = false
  }
}
const total = ref(0)
const originals = computed(() => new Set(props.data.papers.flatMap((p) => p.originals || [])).size)
const storage = ref('当前浏览器不提供容量估算')
const format = (v: number) =>
  v > 1024 ** 3
    ? (v / 1024 ** 3).toFixed(1) + ' GiB'
    : v > 1024 ** 2
      ? (v / 1024 ** 2).toFixed(2) + ' MiB'
      : Math.ceil(v / 1024) + ' KiB'
onMounted(async () => {
  try {
    total.value = await db.materials.count()
    const info = await navigator.storage?.estimate()
    if (info?.quota)
      storage.value = '本站约用 ' + format(info.usage || 0) + ' / 估算配额 ' + format(info.quota)
  } catch {
    /* estimate is optional */
  }
})
async function download() {
  busy.value = true
  error.value = ''
  try {
    const blob = await fullBackup()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = '拾题-' + new Date().toISOString().slice(0, 10) + '.zip'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  } catch {
    error.value = '导出失败，请检查原件或浏览器可用内存。'
  } finally {
    busy.value = false
  }
}
async function inspect(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  incoming.value = undefined
  error.value = ''
  if (!file) return
  busy.value = true
  try {
    incoming.value = await readBackup(file)
  } catch {
    error.value = '无效的拾题备份，未修改当前数据。'
  } finally {
    busy.value = false
  }
}
async function confirmRestore() {
  if (!incoming.value) return
  busy.value = true
  try {
    await restore(incoming.value.data, incoming.value.materials, incoming.value.contents)
    busy.value = false
    emit('done', '试卷、原件与练习记录已恢复')
  } catch {
    error.value = '恢复失败，原有数据已保留。'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <h2>{{ workspace === 'original' ? '本地数据' : workspaceName }}</h2>
  <p v-if="workspace === 'temporary'" class="warning">
    仅在当前页面有效。关闭或刷新前，请导出备份并确认下载完成。
  </p>
  <p v-else-if="workspace === 'files'" class="muted">
    此处的备份、恢复和清除只针对备用题库。请继续使用同一浏览器的备用入口，清除站点数据会移除备用文件。
  </p>
  <p v-else-if="!clearing" class="muted">
    题库保存在当前浏览器的 IndexedDB 中。请使用同一浏览器和访问地址，清理站点数据前先导出备份。
  </p>
  <div v-if="saveState === 'failed'" role="alert" class="warning">备用文件未更新。{{ saveError }}</div>
  <div v-if="!clearing && workspace !== 'temporary'" class="notice"><Database /> {{ storage }}</div>
  <a
    v-if="!clearing && workspace === 'original'"
    class="link"
    href="?storage=files"
    target="_blank"
    rel="noopener"
    >打开独立的备用题库</a
  >
  <small v-if="originals">当前试卷关联 {{ originals }} 份原件</small>
  <small v-if="total > originals"
    >另有 {{ total - originals }} 项独立资料或历史数据，整库备份会一并保留。</small
  >
  <div class="report">
    <div>
      <b>{{ data.papers.length }}</b>套试卷
    </div>
    <div>
      <b>{{ data.questions.length }}</b>道题目
    </div>
    <div>
      <b>{{ data.attempts.length }}</b>次作答
    </div>
  </div>
  <template v-if="!clearing">
    <p>
      ZIP
      备份包含资料库文件和试卷原件（未经脱敏）、题目、题内笔记、原考情况、补充答案、标记、每次作答、练习进度及
      {{ data.studies.length }} 份学习存档（含手写和题面批注）。请将文件保存在私人位置。
    </p>
    <div class="row">
      <button class="primary" :disabled="busy" @click="download"><Download />导出备份</button
      ><button class="btn" :disabled="busy" @click="input?.click()"><Upload />选择备份</button>
    </div>
    <input hidden ref="input" type="file" accept=".json,.zip" @change="inspect" />
    <template v-if="incoming">
      <p class="warning">
        将用备份中的 {{ incoming.data.papers.length }} 套试卷、{{
          incoming.data.questions.length
        }}
        道题和 {{ incoming.data.attempts.length }} 条作答替换{{ workspaceName }}中的全部数据。旧 JSON
        不含原件，恢复后当前原件也会被清除。请先导出当前数据。
      </p>
      <button class="primary danger" :disabled="busy" @click="confirmRestore">确认覆盖并恢复</button>
    </template>
    <button v-if="incoming" class="btn" :disabled="busy" @click="incoming = undefined">取消恢复</button>
    <div v-else class="clear-entry split wrap">
      <small>只清除{{ workspaceName }}的数据</small>
      <button class="btn batch-remove" :disabled="busy" @click="toggleClear(true)">
        <Trash2 />清除所有数据
      </button>
    </div>
  </template>
  <template v-else>
    <div class="delete-summary" role="alert">
      <strong><TriangleAlert :size="18" />清除{{ workspaceName }}所有数据后无法撤销</strong>
      <p v-if="workspace !== 'original'">
        将清除{{ workspaceName }}的资料库、试卷、原件和学习记录。原题库和导出的 ZIP 备份不受影响。
      </p>
      <p v-else>
        将清除资料库、全部原件、历史数据、题内笔记、试卷、题目、作答记录，以及收藏、错题、解析、{{
          props.data.paused.length + (props.data.session ? 1 : 0)
        }}
        轮练习与浏览进度、学习存档、批注、草稿和显示偏好。
      </p>
      <p v-if="workspace === 'original'">
        仅影响当前浏览器的拾题。电脑上的原文件、已导出的备份和其他网站的数据都会保留。
      </p>
    </div>
    <button class="link" :disabled="busy" @click="download"><Download />先导出题库备份</button>
    <label class="field"
      >输入「清除」以确认
      <input
        v-model="confirmation"
        aria-label="清除确认"
        autocomplete="off"
        :disabled="busy"
        placeholder="清除"
      />
    </label>
    <div class="split wrap">
      <button class="btn" :disabled="busy" @click="toggleClear(false)">取消</button>
      <button
        class="primary danger"
        :disabled="busy || confirmation.trim() !== '清除'"
        @click="clearLocal"
      >
        {{ busy ? '正在清除…' : '确认清除所有数据' }}
      </button>
    </div>
  </template>
  <p role="alert" v-if="error" class="warning">{{ error }}</p>
</template>
