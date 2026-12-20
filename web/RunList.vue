<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Snapshot } from './db.ts'
import type { Session } from './model.ts'
import { db, endSessions, forgetStudies } from './db.ts'
import { importStudy } from './backup.ts'
import StudyAction from './StudyAction.vue'
import { Play, Upload } from 'lucide-vue-next'
import { stamp, annotated, type Study } from './study.ts'
const props = defineProps<{ data: Snapshot; archives?: boolean }>()
const emit = defineEmits<{
  read: [study: Study]
  refresh: [message?: string]
  resume: [s: Session]
}>()
const kind = ref('全部'),
  subject = ref(''),
  confirmKey = ref('')
const options = ['全部', '按卷', '随机', '专项', '浏览']
const sessions = computed(() => {
  const { questions, papers, session, paused, attempts } = props.data
  const byPaper = new Map(papers.map((p) => [p.id, p]))
  const byQuestion = new Map(questions.map((q) => [q.id, byPaper.get(q.paperId)!]))
  const submitted = new Map<string, number>()
  for (const a of attempts) {
    const run = a.id.slice(0, a.id.lastIndexOf(':'))
    submitted.set(run, (submitted.get(run) || 0) + 1)
  }
  return (session ? [session, ...paused] : paused).map((s) => {
    const from = [...new Set(s.ids.map((id) => byQuestion.get(id)!))]
    const subjects = [...new Set(from.map((p) => p.subject))]
    const category =
      s.category ||
      (s.mode === '浏览'
        ? '浏览'
        : s.name.includes('随机练习')
          ? '随机'
          : from.length > 1
            ? '专项'
            : '按卷')
    const title =
      category === '随机'
        ? s.name
        : from.length === 1
          ? subjects[0] + ' · ' + from[0].title + (category === '专项' ? ' · ' + s.name : '')
          : s.name
    return { s, category, title, subjects, done: submitted.get(s.run) || 0 }
  })
})
const subjects = computed(() => [...new Set(sessions.value.flatMap((item) => item.subjects))])
const filtered = computed(() =>
  sessions.value.filter(
    (item) =>
      (kind.value === '全部' || item.category === kind.value) &&
      (!subject.value || item.subjects.includes(subject.value)),
  ),
)
const tab = ref(props.archives || !props.data.session ? '学习存档' : '进行中')
const archives = computed(() => tab.value === '学习存档')
watch(subjects, (list) => {
  if (subject.value && !list.includes(subject.value)) subject.value = ''
})
function end(rows: Session[]) {
  if (!rows.length) return
  void act(async () => {
    await endSessions(rows)
    resetSelection()
    emit('refresh', '已结束 ' + rows.length + ' 轮，学习存档和作答记录已保留')
  }, false)
}
const input = ref<HTMLInputElement>(),
  error = ref(''),
  busy = ref(false),
  editing = ref(''),
  name = ref(''),
  download = ref<Study>()
const hasOriginal = computed(() => {
  const ids = new Set(download.value?.ids)
  const papers = new Set(props.data.questions.filter((q) => ids.has(q.id)).map((q) => q.paperId))
  return props.data.questions.some((q) => q.regions?.length && papers.has(q.paperId))
})
const query = ref('')
const liveRuns = computed(() => new Map(sessions.value.map(({ s }) => [s.run, s])))
const records = computed(() => {
  const qs = new Map(props.data.questions.map((q) => [q.id, q]))
  const papers = new Map(props.data.papers.map((p) => [p.id, p]))
  const totals = new Map<string, { answered: number; notes: number }>()
  for (const t of props.data.traces) {
    const n = totals.get(t.run) ?? { answered: 0, notes: 0 }
    if (t.given) n.answered++
    if (annotated(t)) n.notes++
    totals.set(t.run, n)
  }
  return props.data.studies
    .map((a) => {
      const titles = [...new Set(a.ids.map((id) => papers.get(qs.get(id)!.paperId)!.title))]
      return {
        a,
        caption: titles.join('、'),
        ...totals.get(a.id),
      }
    })
    .filter((r) => (r.a.title + r.caption).toLowerCase().includes(query.value.trim().toLowerCase()))
})
const picked = ref(new Set<string>())
const confirming = ref<'' | 'end' | 'delete'>('')
const visibleIds = computed(() =>
  archives.value ? records.value.map(({ a }) => a.id) : filtered.value.map(({ s }) => s.run),
)
const selected = computed(() => visibleIds.value.filter((id) => picked.value.has(id)))
const selectedRuns = computed(() =>
  selected.value.map((id) => liveRuns.value.get(id)).filter((s): s is Session => !!s),
)
const allPicked = computed(
  () => selected.value.length > 0 && selected.value.length === visibleIds.value.length,
)
const filteredSelection = computed(() =>
  archives.value ? !!query.value.trim() : !!subject.value || kind.value !== '全部',
)
function resetSelection() {
  picked.value = new Set()
  confirming.value = ''
  confirmKey.value = ''
  editing.value = ''
}
watch([tab, kind, subject, query], resetSelection)
watch(selected, () => {
  confirming.value = ''
  confirmKey.value = ''
  editing.value = ''
})
function toggleAll() {
  picked.value = new Set(allPicked.value ? [] : visibleIds.value)
}
function removeSelected() {
  const studies = records.value.filter(({ a }) => picked.value.has(a.id)).map(({ a }) => a)
  const ending = selectedRuns.value
  if (!studies.length) return
  void act(async () => {
    await forgetStudies(studies, ending)
    resetSelection()
    emit(
      'refresh',
      (ending.length ? '已结束 ' + ending.length + ' 轮，' : '') +
        '已删除 ' +
        studies.length +
        ' 份学习存档',
    )
  }, false)
}
async function act(fn: () => Promise<unknown>, refresh = true) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await fn()
    editing.value = ''
    confirmKey.value = ''
    if (refresh) emit('refresh')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '操作未完成'
  } finally {
    busy.value = false
  }
}
function load() {
  const file = input.value?.files?.[0]
  if (!file) return
  input.value!.value = ''
  void act(async () => {
    let study: Study
    try {
      study = await importStudy(file)
    } catch (e) {
      throw Error('导入未完成，请检查 .shiti-study 文件。' + (e instanceof Error ? e.message : ''))
    }
    emit('read', study)
  }, false)
}
</script>
<template>
  <template v-if="download"
    ><StudyAction
      :run="download.id"
      :title="download.title"
      download
      :has-original="hasOriginal"
      @cancel="download = undefined"
      @done="download = undefined"
  /></template>
  <template v-else>
    <h2>练习记录</h2>
    <div class="split wrap">
      <div class="segments">
        <button
          v-for="k in ['进行中', '学习存档']"
          :key="k"
          :class="{ active: tab === k }"
          @click="
            () => {
              tab = k
              confirmKey = ''
              error = ''
            }
          "
        >
          {{ k }} ({{ k === '进行中' ? sessions.length : data.studies.length }})
        </button>
      </div>
      <input hidden ref="input" type="file" accept=".shiti-study" @change="load" />
      <button class="btn" :disabled="busy" @click="input?.click()"><Upload />导入存档</button>
    </div>
    <p class="warning" role="alert" v-if="error">{{ error }}</p>
    <template v-if="archives">
      <input type="search" v-model="query" placeholder="搜索存档或试卷" :disabled="busy" />
      <small>作答或批注后自动存档。导入他人的存档只供回看，不计入你的成绩。</small>
    </template>
    <div class="split wrap" v-else>
      <div class="segments wrap">
        <button v-for="k in options" :key="k" :class="{ active: k === kind }" @click="kind = k">
          {{ k }}
        </button>
      </div>
      <select aria-label="按科目筛选进度" v-model="subject">
        <option value="">全部科目</option>
        <option v-for="v in subjects" :key="v">{{ v }}</option>
      </select>
    </div>
    <div class="split wrap selection" v-if="archives || filtered.length">
      <label class="row">
        <input
          type="checkbox"
          :aria-label="archives ? '全选当前学习存档' : '全选当前练习记录'"
          :checked="allPicked"
          :indeterminate="selected.length > 0 && !allPicked"
          :disabled="busy || !visibleIds.length"
          @change="toggleAll"
        />
        {{ filteredSelection ? '全选筛选结果' : '全选' }}
        <small>{{ selected.length }} / {{ visibleIds.length }}</small>
      </label>
      <div v-if="!confirming" class="row wrap">
        <button
          v-if="!archives || selectedRuns.length"
          :class="archives ? 'link' : 'btn'"
          :disabled="!selectedRuns.length || busy"
          @click="confirming = 'end'"
        >
          {{
            archives
              ? '仅结束 ' + selectedRuns.length + ' 轮'
              : '结束所选' + (selected.length ? '（' + selected.length + '）' : '')
          }}
        </button>
        <button
          v-if="archives"
          class="btn"
          :disabled="!selected.length || busy"
          @click="confirming = 'delete'"
        >
          {{ selectedRuns.length ? '结束并删除' : '删除所选'
          }}{{ selected.length ? '（' + selected.length + '）' : '' }}
        </button>
      </div>
      <button v-else class="link" :disabled="busy" @click="confirming = ''">取消</button>
    </div>
    <div class="stack notice" v-if="confirming === 'end' && selectedRuns.length">
      <strong>确认结束选中的 {{ selectedRuns.length }} 轮练习与浏览？</strong>
      <small>结束后无法续答，未交卷的考试不判分。试卷、学习存档、批注和已提交的成绩都会保留。</small>
      <button class="primary danger" :disabled="busy" @click="end(selectedRuns)">
        确认结束 {{ selectedRuns.length }} 轮
      </button>
    </div>
    <div class="stack notice" v-if="confirming === 'delete' && selected.length">
      <strong>确认删除选中的 {{ selected.length }} 份学习存档？</strong>
      <small v-if="selectedRuns.length" class="warning"
        >同时结束关联的 {{ selectedRuns.length }} 轮练习或浏览，无法再继续。未交卷的考试不判分。</small
      >
      <small>存档内的作答、批注和草稿会永久删除。试卷、原件、题目笔记和已提交的成绩都会保留。</small>
      <button class="primary danger" :disabled="busy" @click="removeSelected">
        确认{{ selectedRuns.length ? '结束并' : '' }}删除 {{ selected.length }} 份
      </button>
    </div>
    <template v-if="!archives">
      <div class="saved-runs">
        <article v-for="{ s, category, title, done } in filtered" :key="s.run">
          <div class="split wrap">
            <label class="row">
              <input
                type="checkbox"
                v-model="picked"
                :value="s.run"
                :disabled="busy"
                :aria-label="'选择 ' + title + ' 第 ' + (s.index + 1) + ' 题'"
                @change="confirmKey = ''"
              />
              <span class="chip"
                >{{ category
                }}{{
                  s.submitted
                    ? ' · 已交卷'
                    : s.remainingMs !== undefined
                      ? ' · 已暂停'
                      : s.immersive
                        ? ' · 沉浸刷题'
                        : ''
                }}</span
              >
            </label>
            <small>{{
              s.updated
                ? new Date(s.updated).toLocaleString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '上次进度'
            }}</small>
          </div>
          <h3>{{ title }}</h3>
          <div class="split wrap">
            <span class="muted"
              >第 {{ s.index + 1 }} / {{ s.ids.length }} 题
              <template v-if="s.remainingMs">
                · 剩余 {{ Math.floor(Math.ceil(s.remainingMs / 1000) / 60) }}:{{
                  String(Math.ceil(s.remainingMs / 1000) % 60).padStart(2, '0')
                }}</template
              >
              {{
                s.drafts
                  ? ' · 已答 ' + s.drafts.filter((d) => d.trim()).length + ' 题'
                  : s.mode === '练习'
                    ? ' · 已提交 ' + done + ' 题'
                    : ''
              }}</span
            >
            <div class="row">
              <button
                v-if="!selected.length"
                class="link"
                :disabled="busy"
                @click="confirmKey = confirmKey === s.key ? '' : s.key"
              >
                结束
              </button>
              <button class="soft" :disabled="busy || !!confirming" @click="emit('resume', s)">
                <Play />{{ s.submitted ? '查看结果' : '继续' + s.mode }}
              </button>
            </div>
          </div>
          <div v-if="!selected.length && confirmKey === s.key" class="split wrap">
            <small>{{ '结束后移除续练位置。有作答或批注的记录仍可在学习存档回看。' }}</small><button
              class="link warning"
              :disabled="busy"
              @click="end([s])"
            >
              确认结束本轮
            </button>
          </div>
        </article>
        <p v-if="!filtered.length" class="muted">
          {{
            sessions.length
              ? '当前筛选下没有进行中的记录。'
              : '没有进行中的记录。已保存的内容可在「学习存档」回看。'
          }}
        </p>
      </div>
    </template>
    <template v-else>
      <div class="saved-runs">
        <article v-for="{ a, caption, answered, notes } in records" :key="a.id">
          <div class="split wrap">
            <label class="row">
              <input
                type="checkbox"
                v-model="picked"
                :value="a.id"
                :disabled="busy"
                :aria-label="'选择存档 ' + a.title"
              />
              <span class="chip"
                >{{ a.origin }} · {{ a.mode }}{{ liveRuns.has(a.id) ? ' · 进行中' : '' }}</span
              >
            </label>
            <small>{{ stamp(a.updated) }}</small>
          </div>
          <strong>{{ a.title }}</strong>
          <small
            >{{ caption }} · 已写答案 {{ answered }} / {{ a.ids.length }} ·
            {{ notes }} 题有批注或草稿</small
          >
          <div v-if="editing === a.id" class="row">
            <input v-model="name" maxlength="140" aria-label="存档名称" />
            <button class="btn" @click="editing = ''">取消</button
            ><button
              class="soft"
              :disabled="!name.trim()"
              @click="act(() => db.studies.update(a.id, { title: name.trim() }))"
            >
              保存名称
            </button>
          </div>
          <div v-else-if="confirmKey === a.id" class="split wrap">
            <small>删除这份批注和存档，保留试卷及作答统计。</small>
            <div class="row">
              <button class="link" @click="confirmKey = ''">取消</button
              ><button class="link warning" :disabled="busy" @click="act(() => forgetStudies([a]))">
                确认删除
              </button>
            </div>
          </div>
          <div v-else class="split wrap" :inert="busy || selected.length > 0">
            <div class="row">
              <button
                class="link"
                @click="
                  () => {
                    editing = a.id
                    name = a.title
                  }
                "
              >
                改名
              </button>
              <button class="link" @click="download = a">导出</button>
              <button v-if="!liveRuns.has(a.id)" class="link" @click="confirmKey = a.id">删除</button>
              <button v-else class="link" @click="tab = '进行中'">进行中</button>
            </div>
            <button class="soft" @click="emit('read', a)">阅读回看</button>
          </div>
        </article>
        <p class="muted" v-if="!records.length">
          {{ query.trim() ? '暂无匹配的学习存档' : '暂无学习存档' }}
        </p>
      </div>
    </template></template
  >
</template>
<style scoped>
.saved-runs {
  max-height: 55dvh;
  overflow: auto;
}
.saved-runs [inert] {
  opacity: 0.45;
}
.selection {
  padding: 8px 3px 0;
  border-top: 1px solid var(--line);
}
.selection .btn {
  min-height: 34px;
  padding: 5px 12px;
}
label {
  cursor: pointer;
}
article {
  display: grid;
  gap: 9px;
  padding: 15px 3px;
  border-top: 1px solid var(--line);
}
select {
  max-width: 100%;
}
.segments button {
  padding: 7px 10px;
}
</style>
