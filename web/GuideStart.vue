<script setup lang="ts">
import { ref } from 'vue'
import { BookOpen, Bookmark, ArrowUpRight, FileDown, PencilLine } from 'lucide-vue-next'
import { examples, sampleUrl, samplePaper } from './sample.ts'
import { db, saveScans } from './db.ts'
import { workspace } from './workspace.ts'

const emit = defineEmits<{ added: [message: string] }>()
const busy = ref(false)
const message = ref('')
defineExpose({ busy })
async function addSample() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    const paper = await samplePaper()
    if (await db.papers.get(paper.paper.id)) {
      message.value = '这份示例已在题库中，原有记录已保留。'
      return
    }
    await saveScans([paper])
    busy.value = false
    emit('added', paper.files?.length ? '已加入示例卷和解析' : 'PDF 不可用，已加入文字版和解析')
  } catch {
    message.value = '示例未加入。请检查站点连接和浏览器可用空间，然后重试。'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="stack introduction">
    <h2>新手指南</h2>
    <p>点「下一步」看完整演示，或在高亮区域亲自操作。每一步都可以回看、跳过。</p>
    <ol>
      <li>
        <BookOpen />
        <div><b>读原题，选答案</b><br />从一张速度图开始，提交后对照解析。</div>
      </li>
      <li>
        <PencilLine />
        <div><b>把思路写在题面上</b><br />给图像做批注，也可以在草稿纸上推导。</div>
      </li>
      <li>
        <Bookmark />
        <div><b>回到值得再看的题</b><br />看整份试卷，从收藏、存疑或错题本开始复习。</div>
      </li>
    </ol>
    <a class="primary" href="?demo=1" target="_blank" rel="noopener">开始引导体验 <ArrowUpRight /></a>
    <small>新标签页使用独立示例题库。刷新可重新体验，不会更改当前题库。</small>
    <div class="downloads">
      <a v-for="item in examples" :key="item.file" :href="sampleUrl(item.file)" :download="item.title">
        <FileDown />{{ item.name }}
      </a>
    </div>
    <template v-if="workspace === 'original'">
      <button class="btn" :disabled="busy" @click="addSample">
        {{ busy ? '正在准备示例…' : '将示例卷加入我的题库' }}
      </button>
      <small
        >只加入 12 道题和解析，不带入体验记录。PDF
        无法解析时优先使用原卷图片，图片也不可用时使用文字版。</small
      >
    </template>
    <p v-if="message" class="warning" role="status">{{ message }}</p>
  </section>
</template>
<style scoped>
.introduction ol {
  margin: 0;
  padding: 16px;
  display: grid;
  gap: 14px;
  background: var(--mint);
  border-radius: 14px;
}
.introduction li {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  font-size: 14px;
}
.introduction li svg {
  color: var(--green);
  margin-top: 3px;
}
.introduction small {
  color: var(--muted);
}
.introduction a {
  text-decoration: none;
}
.downloads {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16px;
  border-top: 1px solid var(--line);
  padding-top: 15px;
}
.downloads a {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--green);
  font-size: 14px;
}
</style>
