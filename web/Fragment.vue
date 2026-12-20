<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import type { Region } from './model.ts'
import { renderPage, cropPage } from './pageCanvas.ts'
const props = defineProps<{ id: string; area: Region; file?: File }>()
const canvas = ref<HTMLCanvasElement>()
const visible = ref(false),
  error = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (!window.IntersectionObserver) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(
    (e) => {
      visible.value = e[0].isIntersecting
    },
    { rootMargin: '600px' },
  )
  observer.observe(canvas.value!)
})
onBeforeUnmount(() => observer?.disconnect())
watch(
  () => [visible.value, props.id, props.file, { ...props.area }],
  async (_, __, cleanup) => {
    const target = canvas.value
    if (!target) return
    if (!visible.value) {
      target.width = target.height = 1
      return
    }
    let gone = false
    cleanup(() => {
      gone = true
    })
    error.value = false
    try {
      const page = await renderPage(props.id, props.area.page, props.file)
      if (gone) return
      cropPage(page, props.area, target)
      target.style.aspectRatio = target.width + '/' + target.height
    } catch {
      if (!gone) error.value = true
    }
  },
)
</script>
<template>
  <canvas
    ref="canvas"
    class="fragment"
    :style="{ aspectRatio: area.w / (area.h * 1.414) }"
    :aria-label="'原题 · 第 ' + area.page + ' 页'"
  ></canvas>
  <small v-if="error" class="warning">无法显示第 {{ area.page }} 页，请核对原件。</small>
</template>
<style scoped>
.fragment {
  display: block;
  width: 100%;
  height: auto;
  background: white;
  border-radius: 4px;
}
</style>
