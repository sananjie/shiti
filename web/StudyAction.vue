<script setup lang="ts">
import { ref } from 'vue'
import { layers, stamp, type Layer } from './study.ts'
import { copyStudy } from './db.ts'
import { exportStudy } from './backup.ts'
const props = defineProps<{ run: string; title: string; download?: boolean; hasOriginal?: boolean }>()
const emit = defineEmits<{ done: [msg: string]; cancel: [] }>()
const name = ref(props.title + (props.download ? '' : ' · ' + stamp(Date.now())))
const keep = ref<Layer[]>([...layers])
const include = ref(false),
  busy = ref(false),
  error = ref('')
async function save() {
  if (busy.value) return
  busy.value = true
  try {
    if (props.download) {
      const blob = await exportStudy(props.run, keep.value, include.value)
      const a = document.createElement('a')
      a.download = name.value + '.shiti-study'
      a.href = URL.createObjectURL(blob)
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      emit('done', '已生成独立存档')
    } else {
      await copyStudy(props.run, name.value, keep.value)
      emit('done', '已保存快照，可在练习记录中回看')
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '存档操作失败'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <h2>{{ download ? '导出练习存档' : '另存为快照' }}</h2>
  <small v-if="!download"
    >当前学习进度自动保存。快照会单独保留此刻选择的内容，继续做题不会覆盖它。</small
  >
  <label class="field"
    >{{ download ? '文件名' : '存档名称' }}<input v-model="name" maxlength="140"
  /></label>
  <div class="row wrap">
    <label class="row" v-for="k in layers" :key="k"
      ><input type="checkbox" v-model="keep" :value="k" />{{ k }}</label
    >
  </div>
  <small>可同时保留文字和手写内容。阅读时可在「显示内容」中分别开关。</small>
  <template v-if="download">
    <small
      >包含本轮涉及的整套试题、参考答案及解析，不含长期笔记、收藏和其他练习。仅分享你有权提供的资料。</small
    >
    <label v-if="hasOriginal" class="row warning"
      ><input type="checkbox" v-model="include" />附带切题所需的完整原件（可能含个人信息）</label
    >
  </template>
  <p v-if="error" role="alert" class="warning">{{ error }}</p>
  <div class="split">
    <button class="btn" @click="emit('cancel')">取消</button
    ><button
      class="primary"
      :disabled="!name.trim() || !keep.length || busy || (download && hasOriginal && !include)"
      @click="save"
    >
      {{ download ? '下载存档' : '保存快照' }}
    </button>
  </div>
</template>
