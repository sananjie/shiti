<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { InputText } from './model.ts'
import { ScanText } from 'lucide-vue-next'
defineProps<{ busy: boolean }>()
const emit = defineEmits<{ preview: [input: InputText]; pdf: [files: File[]] }>()
const input = ref<HTMLInputElement>()
const running = defineModel<boolean>('running', { required: true })
const status = ref('')
const notice = ref('')
let job: AbortController | undefined
onBeforeUnmount(() => job?.abort())
async function choose(event: Event) {
  const field = event.target as HTMLInputElement
  const files = Array.from(field.files || [])
  field.value = ''
  if (!files.length || running.value) return
  if (files.some((f) => /\.pdf$/i.test(f.name))) return emit('pdf', files)
  running.value = true
  notice.value = ''
  status.value = '正在准备识别…'
  job = new AbortController()
  const { signal } = job
  try {
    const { recognizePages } = await import('./ocr.ts')
    const result = await recognizePages(files, signal, (m) => (status.value = m))
    if (!signal.aborted)
      emit('preview', {
        path: files[0].name,
        files,
        text: result.text,
        recognition: result.recognition,
        ocr: 'recognized',
        warnings: ['通过 OCR 识别，请对照原图核对遗漏、字母和数字。'],
      })
  } catch (e) {
    status.value = ''
    notice.value = signal.aborted
      ? '已停止识别。'
      : (e as Error).name === 'PasswordException'
        ? 'PDF 需要密码，请使用无密码的副本。'
        : e instanceof Error
          ? e.message
          : '识别失败，请确认文件完整后重试。'
  } finally {
    running.value = false
  }
}
</script>
<template>
  <section class="ocr-panel">
    <p>按页序选择多张 JPG、PNG、WebP 图片，合并为一套试卷。选择 PDF 后可单独设置处理方式。</p>
    <input
      hidden
      type="file"
      ref="input"
      multiple
      accept=".jpg,.jpeg,.png,.webp,.pdf"
      @change="choose"
    />
    <button v-if="running" class="btn" @click="job?.abort()">停止识别</button>
    <button v-else class="btn" :disabled="busy" @click="input?.click()">
      <ScanText />选择图片或扫描件
    </button>
    <small role="status" v-if="status">{{ status }}</small>
    <small v-if="notice" class="warning">{{ notice }}</small>
  </section>
</template>
<style scoped>
.ocr-panel {
  display: grid;
  gap: 12px;
}
.ocr-panel p {
  font-size: 13px;
  color: var(--muted);
}
.ocr-panel small {
  overflow-wrap: anywhere;
}
</style>
