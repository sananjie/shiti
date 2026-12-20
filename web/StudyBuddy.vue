<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import painting from './art/buddy-original.jpg?inline'

const lines = [
  '戳到我啦！下一题换你上 ( •̀ᴗ•́ )و',
  '我盯鼠标，你盯题，分工完美 (•̀ᴗ•́)✧',
  '今天的脑袋也在发芽呢 (˶ᵔ ᵕ ᵔ˶)',
  '再戳就要收一题当学费啦 (˵ •̀ ᴗ •́ ˵)',
  '卡住啦？先画个问号，待会儿一起想 (｡•ᴗ•｡)',
  '偷偷告诉你，做一道也算开学了 ʕ•ᴥ•ʔ',
  '揉揉眼睛，喝口水，我帮你看着卷子 (ᵔ◡ᵔ)',
  '你负责思考，我负责鼓掌！(ﾉ◕ヮ◕)ﾉ',
]
const bearLines = ['如果github有star就很开心了！', '这是我朋友的oc喔！！']
const face = ref<SVGRectElement>()
const mainButton = ref<HTMLButtonElement>()
const toyButton = ref<HTMLButtonElement>()
const teddy = ref('')
const x = ref(0),
  y = ref(0)
const step = ref(0)
const speaking = computed(() => step.value >= 7)
const caption = ref('')
const response = ref('')
let next = 0
let reactionId = 0
let talkTimer: number | undefined
let reactionTimer: number | undefined
let loading = false
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
// Portrait coordinates are in the reference painting's native 1280-unit space.
const pose = computed(() => {
  switch (step.value) {
    case 5:
      return 'translate(-16 159) rotate(22 650 20)'
    case 6:
      return 'translate(0 72) rotate(3 650 20)'
    case 7:
    case 8:
      return 'translate(0 0) rotate(0 650 20)'
    default:
      return 'translate(0 325) rotate(0 650 20)'
  }
})
const gaze = computed(() => {
  if (reduced?.matches) return { dx: 0, dy: 0 }
  if (step.value === 8) return { dx: 0, dy: -1 }
  return { dx: x.value, dy: y.value }
})
function offset(horizontal: number, vertical: number) {
  return 'translate(' + horizontal * gaze.value.dx + 'px,' + vertical * gaze.value.dy + 'px)'
}
function look(e: PointerEvent) {
  if (!face.value || e.pointerType === 'touch' || reduced?.matches) return
  const box = face.value.getBoundingClientRect()
  if (!box.width) return
  const dx = e.clientX - (box.x + box.width / 2)
  const dy = e.clientY - (box.y + box.height / 2)
  const distance = Math.max(56, Math.hypot(dx, dy))
  x.value = dx / distance
  y.value = dy / distance
}
function rest() {
  x.value = 0
  y.value = 0
}

// Load the transparent artwork only for visitors who interact with the character.
async function prepareBear() {
  if (teddy.value || loading) return
  loading = true
  try {
    const asset = await import('./art/buddy-peek.png?inline')
    teddy.value = asset.default
  } catch {
    // A reload can replace a hashed chunk. Keep the ordinary lines available.
    if (step.value >= 5) step.value = 4
  } finally {
    loading = false
  }
}
function hideBear() {
  if (toyButton.value && document.activeElement === toyButton.value)
    mainButton.value?.focus({ preventScroll: true })
  step.value = 0
  caption.value = ''
}
function secondLine() {
  if (step.value !== 7) return
  window.clearTimeout(talkTimer)
  step.value = 8
  caption.value = bearLines[1]
  talkTimer = window.setTimeout(hideBear, 4200)
}
function poke(event: MouseEvent) {
  if (speaking.value) {
    secondLine()
    return
  }
  void prepareBear()
  window.clearTimeout(talkTimer)
  window.clearTimeout(reactionTimer)
  reactionId++
  const target = event.target as Element
  response.value = target.getAttribute('data-part') || 'head'
  reactionTimer = window.setTimeout(() => (response.value = ''), 680)
  step.value++
  if (step.value === 7) {
    caption.value = bearLines[0]
    talkTimer = window.setTimeout(secondLine, 7000)
    return
  }
  caption.value = lines[next]
  next = (next + 1) % lines.length
  talkTimer = window.setTimeout(() => (caption.value = ''), 5400)
}
onBeforeUnmount(() => {
  window.clearTimeout(talkTimer)
  window.clearTimeout(reactionTimer)
})
defineExpose({ look, rest })
</script>
<template>
  <div class="buddy-area" :data-step="step" :data-reaction="response">
    <svg class="decor" viewBox="0 0 420 260" aria-hidden="true" fill="none">
      <defs><path id="study-star" d="M0 -13 Q1 -1 10 0 Q1 1 0 13 Q-1 1 -10 0 Q-1 -1 0 -13Z" /></defs>
      <circle cx="240" cy="185" r="148" fill="#fffdf4" opacity=".55" />
      <circle
        cx="240"
        cy="185"
        r="158"
        stroke="#fffdf5"
        stroke-dasharray="2 6"
        stroke-width="2"
        stroke-linecap="round"
      />
      <path
        d="M48 213q-6 14 16 17c49 8 176-29 265-83 50-31 74-53 66-62q-5-7-34 0"
        stroke="#fffdf6"
        stroke-width="1.6"
        opacity=".95"
      />
      <g stroke="#d8a354" stroke-width="1.15" fill="#ffda83">
        <use href="#study-star" x="116" y="114" />
        <use href="#study-star" transform="translate(355 69) scale(.83)" />
      </g>
      <g fill="#fff">
        <use href="#study-star" transform="translate(100 130) scale(.52)" />
        <use href="#study-star" transform="translate(372 60) scale(.44)" />
        <use href="#study-star" transform="translate(377 192) scale(1.05)" />
        <circle cx="70" cy="201" r="3" />
        <circle cx="145" cy="48" r="3" />
      </g>
    </svg>
    <div class="words" aria-live="polite" aria-atomic="true">
      <span v-if="caption" class="balloon" :class="{ 'bear-line': speaking }" :key="caption">{{
        caption
      }}</span>
      <span v-else class="poke-hint" aria-hidden="true"
        >戳戳我
        <svg
          viewBox="0 0 65 31"
          fill="none"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.65"
        >
          <path d="M3 3c3 14 25 21 28 12 3-8-13-7-9 2 4 8 20 10 36 2m-9-4 11 3-6 9" />
        </svg>
      </span>
    </div>
    <div class="cast">
      <button type="button" class="buddy" ref="mainButton" aria-label="戳戳小熊女孩" @click="poke">
        <svg class="figure" aria-hidden="true" viewBox="190 -148 920 1078">
          <defs>
            <!-- Keep the supplied JPEG intact. The outline follows the central figure up to the bow. -->
            <image id="study-paint" :href="painting" width="1280" height="1280" />
            <path
              id="study-outline"
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="
              M226 951 Q220 909 244 890 Q260 876 284 896 L300 891
              Q280 835 313 759 Q290 770 273 760 Q294 763 304 747
              Q270 769 252 729 Q264 753 310 729 Q335 715 351 684
              Q367 654 375 626 Q324 658 298 627 Q271 625 277 603 Q275 619 299 621 Q291 600 302 592 Q292 609 305 622 Q347 624 370 574
              Q347 564 385 522 L368 515 Q309 532 351 450 Q380 393 434 314
              L439 307 Q429 278 437 206 Q440 176 509 192 C558 135 605 101 628 107 Q638 108 654 122 Q710 114 728 123 Q786 150 832 204
              Q879 196 883 212 Q896 236 886 291 Q923 383 950 450 Q978 507 963 528 Q967 549 953 568
              Q966 624 1036 601 Q1005 646 984 644 Q1014 696 1002 745 Q1050 757 1066 726 Q1046 777 970 774
              Q1011 825 1056 803 Q1045 833 970 793 Q1000 824 1005 917 Q1007 949 981 961 L960 950 Z
              M425 367 Q375 418 360 447 Q352 511 385 521 Q381 438 425 367Z
              M908 407 C923 428 948 454 957 490 Q961 512 937 508 Q916 482 908 407Z"
            />
            <clipPath id="study-portrait"><use href="#study-outline" clip-rule="evenodd" /></clipPath>
            <clipPath id="study-irises">
              <ellipse cx="568" cy="453" rx="21" ry="22" />
              <ellipse cx="745" cy="475" rx="21" ry="22" />
            </clipPath>
            <clipPath id="study-ear-l">
              <path
                d="M438 315Q430 276 437 207Q440 171 532 198L549 195L554 210L565 216Q496 282 453 380Z"
              />
            </clipPath>
            <clipPath id="study-ear-r">
              <path d="M758 230Q829 193 878 206Q899 218 886 291L891 326L865 349Q815 312 758 230Z" />
            </clipPath>
            <radialGradient id="study-blush">
              <stop stop-color="#ff8c81" stop-opacity=".72" />
              <stop offset="1" stop-color="#ff9c94" stop-opacity="0" />
            </radialGradient>
            <image v-if="teddy" id="study-toy" :href="teddy" x="426" y="-129" width="460" height="307" />
            <clipPath id="study-paws"><rect x="490" y="78" width="320" height="90" /></clipPath>
          </defs>
          <g class="breath">
            <g v-if="teddy" class="bear-shift" :transform="pose">
              <use href="#study-toy" />
            </g>
            <use
              href="#study-outline"
              fill="none"
              stroke="#fffdf7"
              stroke-width="26"
              stroke-linejoin="round"
            />
            <use href="#study-paint" clip-path="url(#study-portrait)" />
            <rect class="face" ref="face" x="502" y="403" width="304" height="120" fill="none" />
            <g class="pupils" :style="{ transform: offset(5.8, 4) }">
              <use href="#study-paint" clip-path="url(#study-irises)" />
            </g>
            <g class="glints" :style="{ transform: offset(11, 8) }" fill="#fffdf6">
              <circle cx="560" cy="447" r="4.4" />
              <circle cx="737" cy="469" r="4.4" />
              <g opacity=".82">
                <circle cx="576" cy="464" r="2.5" />
                <circle cx="753" cy="486" r="2.5" />
              </g>
            </g>
            <g v-if="response" :key="reactionId" class="reaction">
              <g v-if="response === 'cheek'" class="rosy">
                <ellipse cx="567" cy="512" rx="58" ry="30" fill="url(#study-blush)" />
                <ellipse cx="741" cy="532" rx="54" ry="29" fill="url(#study-blush)" />
                <path
                  d="M551 504l-4 11m18-10-4 11m18-9-4 10m148 5-4 11m18-10-4 11m18-9-4 10"
                  stroke="#e78679"
                  stroke-width="3"
                  stroke-linecap="round"
                />
              </g>
              <g
                v-if="response === 'bow'"
                class="sparks"
                fill="#ffdc7d"
                stroke="#fff7d9"
                stroke-width="1.5"
              >
                <use href="#study-star" transform="translate(524 783) scale(2.2)" />
                <use href="#study-star" transform="translate(640 686) scale(1.7)" />
                <use href="#study-star" transform="translate(759 729) scale(2.5)" />
                <use href="#study-star" transform="translate(734 839) scale(1.4)" />
              </g>
              <g v-if="response === 'left-ear' || response === 'right-ear'">
                <use
                  v-if="response === 'left-ear'"
                  class="twitch left"
                  href="#study-paint"
                  clip-path="url(#study-ear-l)"
                />
                <use v-else class="twitch right" href="#study-paint" clip-path="url(#study-ear-r)" />
                <path
                  class="ticks"
                  :d="
                    response === 'left-ear' ? 'M391 189l-35-20m52-6-19-37' : 'M913 198l38-24m-55-4 17-37'
                  "
                  stroke="#ce875d"
                  fill="none"
                  stroke-width="9"
                  stroke-linecap="round"
                />
              </g>
            </g>
            <use
              v-if="teddy"
              href="#study-toy"
              clip-path="url(#study-paws)"
              class="paws"
              :class="{ shown: speaking }"
            />
          </g>
          <g class="hit-zones" fill="transparent">
            <path data-part="head" d="M440 366Q452 90 652 100T905 390L816 447H482Z" />
            <ellipse data-part="left-ear" cx="490" cy="261" rx="88" ry="99" />
            <ellipse data-part="right-ear" cx="831" cy="274" rx="91" ry="93" />
            <ellipse data-part="cheek" cx="556" cy="524" rx="101" ry="84" />
            <ellipse data-part="cheek" cx="749" cy="536" rx="100" ry="82" />
            <ellipse data-part="bow" cx="649" cy="799" rx="151" ry="140" />
          </g>
        </svg>
      </button>
      <button
        type="button"
        ref="toyButton"
        v-if="speaking"
        class="toy-touch"
        aria-label="戳戳小熊玩偶"
        @click="secondLine"
      ></button>
    </div>
  </div>
</template>
<style scoped>
.buddy-area {
  position: absolute;
  height: min(100%, 278px);
  aspect-ratio: 920/1078;
  right: 6.5%;
  bottom: 0;
  pointer-events: none;
  --zoom: 1.21;
  --timing: cubic-bezier(0.2, 0.75, 0.2, 1);
}
.buddy-area[data-step='5'] {
  --zoom: 1.13;
}
.buddy-area[data-step='6'] {
  --zoom: 1.065;
}
.buddy-area[data-step='7'],
.buddy-area[data-step='8'] {
  --zoom: 1;
}
.decor {
  position: absolute;
  width: 189%;
  height: auto;
  left: -58%;
  bottom: -4%;
  overflow: visible;
}
.cast {
  position: absolute;
  inset: 0;
  transform-origin: center bottom;
  transform: scale(var(--zoom));
  transition: transform 0.52s var(--timing);
}
.buddy,
.toy-touch {
  position: absolute;
  border-radius: 46%;
  pointer-events: auto;
  padding: 0;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
  user-select: none;
}
.buddy {
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}
.toy-touch {
  width: 36%;
  height: 23%;
  min-height: 38px;
  left: 32%;
  top: 4%;
}
.figure {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.figure use {
  pointer-events: none;
}
.breath {
  animation: breathe 5.6s ease-in-out infinite;
}
.buddy-area[data-reaction='head'] .figure {
  animation: nod 0.54s ease-in-out;
  transform-origin: center bottom;
}
.pupils,
.glints {
  transition: transform 0.17s ease-out;
}
.bear-shift {
  transition: transform 0.52s var(--timing);
}
.paws {
  opacity: 0;
  transition: opacity 0.09s;
}
.paws.shown {
  opacity: 1;
  transition-delay: 0.36s;
}
.twitch {
  animation: twitch 0.52s ease-out;
}
.left {
  transform-origin: 456px 357px;
  --turn: -4deg;
}
.right {
  transform-origin: 854px 340px;
  --turn: 4deg;
}
.rosy,
.ticks {
  animation: flush 0.67s ease-in-out both;
}
.sparks {
  transform-box: fill-box;
  transform-origin: center;
  animation: shine 0.65s ease-out both;
}
.words {
  position: absolute;
  z-index: 1;
  top: 13%;
  right: 103%;
  width: clamp(158px, calc(48vw - 209px), 222px);
  display: flex;
  justify-content: flex-end;
  transition: top 0.38s var(--timing);
}
.poke-hint {
  color: #4b755f;
  font-size: 15px;
  letter-spacing: 0.12em;
  white-space: nowrap;
  transform: translate(-6px, 9px) rotate(-7deg);
  font-weight: 550;
}
.poke-hint svg {
  width: 57px;
  display: block;
  transform: translate(24px, 4px);
}
.balloon {
  position: relative;
  display: block;
  padding: 12px 16px;
  font-size: 14px;
  line-height: 1.65;
  color: #315a48;
  border: 1px solid #bad4bd;
  border-radius: 19px 19px 6px 19px;
  background: #fffef8;
  box-shadow: 0 4px 0 #b8d4bc42;
  animation: appear 0.28s var(--timing);
  overflow-wrap: anywhere;
  text-wrap: pretty;
}
.balloon::after {
  content: '';
  position: absolute;
  right: -6px;
  top: 58%;
  background: inherit;
  width: 10px;
  height: 10px;
  border: inherit;
  border-left: none;
  border-bottom: none;
  transform: rotate(45deg);
}
.words:has(.bear-line) {
  top: 6%;
  right: 79%;
}
.bear-line {
  border-color: #dfbda4;
  background: #fffbf1;
  color: #78503c;
  box-shadow: 0 4px 0 #e1bea536;
}
.bear-line::after {
  top: 35%;
}
@keyframes nod {
  38% {
    transform: translateY(2.1%) rotate(-1.4deg);
  }
}
@keyframes breathe {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-6px);
  }
}
@keyframes twitch {
  32% {
    transform: rotate(var(--turn));
  }
  60% {
    transform: rotate(0);
  }
  76% {
    transform: rotate(calc(var(--turn) * 0.45));
  }
}
@keyframes flush {
  0%,
  100% {
    opacity: 0;
  }
  22%,
  58% {
    opacity: 1;
  }
}
@keyframes shine {
  0% {
    opacity: 0;
    transform: scale(0.55);
  }
  35% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.44) rotate(8deg);
  }
}
@keyframes appear {
  from {
    opacity: 0;
    transform: translate(4px, 5px) scale(0.97);
  }
}
@media (max-width: 930px) {
  .buddy-area {
    right: 4.6%;
    max-height: 238px;
  }
  .words {
    top: 8%;
    right: 101%;
    width: clamp(141px, calc(48vw - 200px), 209px);
  }
  .balloon {
    padding: 9px 12px;
    font-size: 13px;
  }
}
@media (min-width: 631px) and (max-width: 760px) {
  .buddy-area {
    height: min(100%, 28vw);
  }
  .words {
    top: 0;
    right: 99%;
  }
  .balloon {
    padding: 8px 10px;
    font-size: 12.5px;
  }
}
@media (max-width: 630px) {
  .buddy-area {
    right: 8%;
    height: 164px;
  }
  .words {
    width: min(208px, calc(87vw - 158px));
    top: 19%;
    right: 105%;
  }
  .words:has(.bear-line) {
    top: 8%;
    right: 87%;
  }
  .balloon {
    font-size: 12.5px;
    padding: 9px 11px;
  }
  .poke-hint {
    font-size: 14px;
    transform: translate(-14px, 5px) rotate(-7deg);
  }
  .toy-touch {
    min-width: 44px;
    min-height: 44px;
  }
}
@media (max-width: 380px) {
  .buddy-area {
    height: 142px;
  }
  .words {
    width: calc(88vw - 144px);
    right: 102%;
    top: 9%;
  }
  .balloon {
    font-size: 12px;
    padding: 7px 9px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cast,
  .figure,
  .breath,
  .bear-shift,
  .paws,
  .words,
  .pupils,
  .glints,
  .balloon,
  .reaction *,
  .buddy-area[data-reaction] .figure {
    animation: none;
    transition: none;
  }
}
</style>
