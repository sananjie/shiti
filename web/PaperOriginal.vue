<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { ArrowLeft, Download } from 'lucide-vue-next'
import { db } from './db.ts'
import { asFile, sizeLabel } from './materials.ts'
import type { Material } from './model.ts'
import { extension, isPicture, supported } from './formats.ts'
import { readDocument } from './folders.ts'
import OriginalReader from './OriginalReader.vue'

const props = defineProps<{ id: string; library?: boolean }>()
const emit = defineEmits<{ back: []; convert: [file: File, subject: string] }>()
const original = shallowRef<Material>()
const file = shallowRef<File>()
const text = ref('正在打开试卷原件…')
const error = ref('')
const media = ref('')
const formats: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
}
let closed = false
onBeforeUnmount(() => {
  closed = true
  if (media.value) URL.revokeObjectURL(media.value)
})
const paged = computed(
  () => file.value && (extension(file.value.name) === 'pdf' || isPicture(file.value.name)),
)

onMounted(async () => {
  try {
    const [item, content] = await Promise.all([db.materials.get(props.id), db.contents.get(props.id)])
    if (closed) return
    if (!item?.name || !content) throw Error()
    original.value = item
    file.value = asFile(item, content.bytes)
    void annotate({ accessed: Date.now() })
    if (paged.value) return
    const type = formats[extension(item.name)]
    if (typeof type === 'string') {
      media.value = URL.createObjectURL(new Blob([content.bytes], { type }))
      return
    }
    if (!supported(item.name)) {
      text.value = '请下载原件查看。'
      return
    }
    const parts = await readDocument(file.value, item.name, () => {})
    text.value =
      parts
        .map((p) => p.text || p.issue)
        .filter(Boolean)
        .join('\n\n') || '没有提取到正文。'
  } catch {
    text.value = file.value ? '无法预览，请下载原件查看。' : '未能读取试卷原件，请检查本地备份。'
  }
})

async function annotate(change: Partial<Material>) {
  if (!original.value) return
  original.value = { ...original.value, ...change }
  try {
    if (!(await db.materials.update(props.id, change))) throw Error()
  } catch {
    error.value = '原卷批注或阅读位置未保存，请检查本地存储。'
  }
}

function download() {
  if (!file.value) return
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file.value)
  link.download = file.value.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
</script>

<template>
  <div class="split wrap" :style="{ paddingRight: library ? '0' : '44px' }">
    <button class="link" @click="emit('back')">
      <ArrowLeft />{{ library ? '返回资料库' : '返回试卷管理' }}
    </button>
    <div class="row wrap">
      <button v-if="file" class="btn" @click="download">
        <Download />下载原件 · {{ sizeLabel(file.size) }}
      </button>
      <button
        v-if="library && file && original && supported(file.name, true)"
        class="primary"
        @click="emit('convert', file, original.subject)"
      >
        用原件出卷
      </button>
    </div>
  </div>
  <h2 v-if="file" style="overflow-wrap: anywhere">{{ file.name }}</h2>
  <slot />
  <p v-if="error" class="warning" role="alert">{{ error }}</p>
  <OriginalReader v-if="file && paged" :files="[file]" :material="original" @update="annotate" />
  <video
    v-else-if="media"
    :src="media"
    controls
    preload="metadata"
    style="max-width: 100%; max-height: 64vh"
  />
  <div class="pre" v-else>{{ text }}</div>
</template>
