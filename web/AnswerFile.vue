<script setup lang="ts">
import { computed, ref, shallowRef, onBeforeUnmount } from 'vue'
import { FileInput, FileDown } from 'lucide-vue-next'
import { readDocument } from './folders.ts'
import { accept } from './formats.ts'
import { matchKey } from './answerKey.ts'
import type { InputText, Paper, Proposal, Question } from './model.ts'

const props = defineProps<{ paper: Paper; questions: Question[]; explain: boolean; disabled: boolean }>()
const emit = defineEmits<{ preview: [rows: Proposal[]] }>()
const sheets = shallowRef<InputText[]>([])
const sheet = ref(0)
const input = ref<HTMLInputElement>()
const busy = ref(false)
const status = ref('')
const errors = ref<string[]>([])
const gap = ref<number[]>([])
const fileName = ref('')
const sample =
  'data:text/csv;charset=utf-8,' +
  encodeURIComponent(
    '\uFEFF题号,答案,解析\r\n1,B,两个 1 相加得 2。\r\n2,"A,C",偶数可以被 2 整除。\r\n3,正确,0 也是偶数。',
  )
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})
const source = computed(() => sheets.value[sheet.value])
function reset() {
  emit('preview', [])
  errors.value = []
  gap.value = []
  status.value = ''
}
function preview() {
  reset()
  if (!source.value) return
  try {
    const result = matchKey(source.value, props.questions, props.explain)
    errors.value = result.warnings
    gap.value = result.missing
    status.value =
      '「' +
      props.paper.title +
      '」匹配到 ' +
      result.rows.length +
      ' 题，仍有 ' +
      result.missing.length +
      ' 题未匹配。'
    emit('preview', result.rows)
  } catch (e) {
    errors.value = [e instanceof Error ? e.message : '无法识别这份文件。']
  }
}
async function choose(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (!file || busy.value) return
  reset()
  sheets.value = []
  sheet.value = 0
  fileName.value = file.name
  status.value = '正在读取文件…'
  busy.value = true
  try {
    const docs = await readDocument(file, file.name, (info) => (status.value = info), true)
    if (disposed) return
    sheets.value = docs
    preview()
  } catch (e) {
    status.value = ''
    errors.value = [e instanceof Error ? e.message : '读取失败，请检查文件格式。']
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="key-file">
    <p>
      按题号匹配「{{ paper.subject }} / {{ paper.title }}」，只补缺失的{{
        explain ? '解析' : '答案，可附解析'
      }}。已有内容不会被覆盖。
    </p>
    <small
      >支持 TXT、MD、Word、文字版 PDF、PPTX、Excel 和 CSV。{{
        explain
          ? '文档示例为「1. 解析：两个 1 相加得 2。」'
          : '文档可写「1. B 2. AC 3. 正确」或「1-5 ABCDA」。'
      }}表格要有「题号」和「{{ explain ? '解析' : '答案' }}」列。</small
    >
    <div class="row wrap">
      <input
        hidden
        type="file"
        aria-label="读取答案文件"
        :accept="accept"
        ref="input"
        @change="choose"
      />
      <button class="btn" :disabled="busy || disabled" @click="input?.click()">
        <FileInput />{{ fileName ? '重新选择' : '选择答案文件' }}
      </button>
      <a class="link" :href="sample" download="拾题-答案模板.csv"><FileDown :size="16" />下载答案模板</a>
    </div>
    <small v-if="fileName">{{ fileName }}</small>
    <label v-if="sheets.length > 1" class="field"
      >选择对应的工作表
      <select v-model="sheet" :disabled="disabled" @change="preview">
        <option v-for="(s, i) in sheets" :value="i" :key="i">
          {{ s.title || '工作表 ' + (i + 1) }}
        </option>
      </select>
    </label>
    <div v-if="status" class="notice" role="status">{{ status }}</div>
    <details v-if="gap.length || errors.length" :open="errors.length > 0">
      <summary>查看未匹配题号及提示</summary>
      <div class="key-issues">
        <p v-if="gap.length">未匹配题号为 {{ gap.join('、') }}</p>
        <p class="warning" v-for="(w, i) in errors" :key="i">{{ w }}</p>
      </div>
    </details>
  </div>
</template>
<style scoped>
.key-file {
  display: grid;
  gap: 12px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.key-file a {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  text-decoration: none;
}
.key-issues {
  max-height: 170px;
  overflow: auto;
  font-size: 13px;
  margin-top: 8px;
}
.key-issues p {
  margin-bottom: 5px;
}
</style>
