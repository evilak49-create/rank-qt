<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { api } from './api'
import { go } from './navigation'
import { useLocale } from './locale.js'
import { formatBrl } from './money'
import HomeRedPacketEntry from './HomeRedPacketEntry.vue'
import RecordDateFilter from './RecordDateFilter.vue'
import sealed from './assets/reward-envelope-sealed.png'
import unsealed from './assets/reward-envelope-unsealed.png'

defineOptions({ inheritAttrs: false })
const props = defineProps({ member: Object, home: Boolean })
const emit = defineEmits(['refresh-member'])
const { locale, t } = useLocale()
const pending = ref([])
const records = ref(null)
const filters = ref({ platform_name_exact: '', date_from: '', date_to: '' })
const platformNames = ref([])
const loadError = ref(false)
const loading = ref(!props.home)
const opening = ref(false)
const openError = ref(false)
const opened = ref(null)
const activeId = ref(null)
const raining = ref(false)
const dialog = ref(null)
const active = computed(() => pending.value.find(packet => packet.id === activeId.value) ?? pending.value[0])
const request = new AbortController()
let poll
let animation
let page = 1
let requestVersion = 0
let checkingRain = false

const sparks = Array.from({ length: 28 }, (_, index) => {
  const angle = index * Math.PI * 2 / 28
  const radius = 76 + (index * 31 % 61)
  return {
    '--x': Math.round(Math.cos(angle) * radius) + 'px',
    '--y': Math.round(Math.sin(angle) * radius * .8) + 'px',
    '--spin': (index * 79 % 260 - 130) + 'deg',
    '--size': (index % 5 === 0 ? 11 : 4 + index % 4) + 'px',
    '--delay': (index * 17 % 116) + 'ms',
  }
})

function rainStyle(i) {
  return {
    '--from': (i * 37 % 96) + 'vw',
    '--spin': (i % 2 ? -1 : 1) * (20 + i * 17 % 120) + 'deg',
    '--delay': (i * 53 % 790) + 'ms',
    '--size': (23 + i * 13 % 36) + 'px',
  }
}

async function show(packet) {
  activeId.value = packet?.id ?? null
  openError.value = false
  opened.value = null
  await nextTick()
  if (dialog.value && !dialog.value.open) dialog.value.showModal()
}

function close() {
  if (opening.value) return
  dialog.value?.close()
}

function onClose() {
  window.clearTimeout(animation)
  raining.value = false
  opened.value = null
  activeId.value = null
}

async function announceRain() {
  if (checkingRain || dialog.value?.open) return
  const batches = new Map(pending.value.filter(packet => !packet.rain_seen)
    .map(packet => [packet.business_day + ' ' + packet.release_at, packet.id]))
  if (!batches.size) return
  checkingRain = true
  try {
    const results = await Promise.allSettled([...batches.values()].map(id =>
      api('/rescue-packets/' + id + '/rain', { method: 'POST', signal: request.signal, background: true })))
    if (request.signal.aborted || !pending.value.length || !results.some(result => result.value?.play)) return
    raining.value = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    await show(pending.value[0])
    animation = window.setTimeout(() => { raining.value = false }, 1550)
  } finally {
    checkingRain = false
  }
}

async function load(targetPage = page, quiet = false) {
  if (props.home && (document.hidden || opening.value)) return
  const version = ++requestVersion
  if (!quiet && !props.home) loading.value = true
  try {
    const query = new URLSearchParams(props.home ? { pending_only: '1' } : { page: targetPage })
    if (!props.home) {
      for (const [key, value] of Object.entries(filters.value)) {
        if (value) query.set(key, value)
      }
    }
    const response = await api('/rescue-packets?' + query, {
      signal: request.signal, background: true,
    })
    if (request.signal.aborted || version !== requestVersion) return
    pending.value = response.pending
    if (!props.home) {
      records.value = response.records
      platformNames.value = response.platform_names ?? []
      page = targetPage
    } else {
      await announceRain()
    }
    loadError.value = false
  } catch {
    if (!request.signal.aborted && version === requestVersion) loadError.value = true
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

async function open() {
  const id = active.value?.id
  if (id == null || opening.value) return
  opening.value = true
  openError.value = false
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const revealAt = performance.now() + (reducedMotion ? 0 : 420)
  ++requestVersion
  try {
    const { data } = await api('/rescue-packets/' + id + '/open', { method: 'POST', signal: request.signal, background: true })
    const remaining = revealAt - performance.now()
    if (remaining > 0 && !request.signal.aborted) {
      await new Promise(resolve => window.setTimeout(resolve, remaining))
    }
    if (request.signal.aborted) return
    opened.value = data
    pending.value = pending.value.filter(packet => packet.id !== id)
    emit('refresh-member')
    if (!props.home) await load(1, true)
  } catch {
    if (!request.signal.aborted) openError.value = true
  } finally {
    opening.value = false
  }
}

function applyFilters(value) {
  filters.value = value
  page = 1
  load()
}

function onVisibility() {
  if (!document.hidden) load(page, true)
}

function formattedDate(value) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(value))
}

onMounted(() => {
  new Image().src = unsealed
  load()
  if (props.home) poll = window.setInterval(() => load(1, true), 15000)
  document.addEventListener('visibilitychange', onVisibility)
})
onUnmounted(() => {
  request.abort()
  window.clearInterval(poll)
  window.clearTimeout(animation)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <HomeRedPacketEntry v-if="home && pending.length" :count="pending.length" />
  <RecordDateFilter v-if="!home" :date-from="filters.date_from" :date-to="filters.date_to"
                    :platform-name="filters.platform_name_exact" :platform-options="platformNames" @change="applyFilters" />
  <div v-if="!home" class="rescue-page">
    <p v-if="loading" role="status">{{ t('正在加载…', 'Carregando…') }}</p>
    <button v-else-if="loadError" type="button" class="text-button" @click="load()">{{ t('重新加载红包', 'Tentar carregar novamente') }}</button>
    <template v-else>
      <section class="rescue-list" aria-labelledby="rescue-pending">
        <h2 id="rescue-pending">{{ t('待拆红包', 'Bônus para abrir') }}</h2>
        <p v-if="!pending.length">{{ t('暂无待拆红包', 'Nenhum bônus para abrir') }}</p>
        <div v-for="packet in pending" :key="packet.id" class="rescue-row">
          <img :src="sealed" alt="">
          <span>
            <strong>{{ packet.platform_name }}</strong>
            <time v-if="packet.release_at" :datetime="packet.release_at">{{ formattedDate(packet.release_at) }}</time>
          </span>
          <button class="primary" type="button" @click="show(packet)">{{ t('拆开', 'Abrir') }}</button>
        </div>
      </section>
      <section class="rescue-list" aria-labelledby="rescue-credits">
        <h2 id="rescue-credits">{{ t('入账记录', 'Histórico de créditos') }}</h2>
        <p v-if="!records?.data?.length">{{ t('暂无入账记录', 'Nenhum crédito registrado') }}</p>
        <div v-for="packet in records?.data" :key="packet.id" class="rescue-row">
          <span>
            <strong>{{ packet.platform_name }}</strong>
            <time :datetime="packet.opened_at">{{ formattedDate(packet.opened_at) }}</time>
          </span>
          <strong>+{{ formatBrl(packet.amount_cents) }}</strong>
        </div>
        <div v-if="records?.last_page > 1" class="rescue-pager">
          <button class="text-button" type="button" :disabled="records.current_page <= 1" @click="load(records.current_page - 1)">{{ t('上一页', 'Anterior') }}</button>
          <span>{{ records.current_page }} / {{ records.last_page }}</span>
          <button class="text-button" type="button" :disabled="records.current_page >= records.last_page" @click="load(records.current_page + 1)">{{ t('下一页', 'Próxima') }}</button>
        </div>
      </section>
    </template>
  </div>
  <Teleport to="body">
    <dialog ref="dialog" class="rescue-dialog"
            :class="{ 'is-raining': raining, 'is-charging': opening && !opened, 'is-revealed': opened }" :aria-label="t('我的红包')"
            @close="onClose" @cancel.prevent="close">
      <div v-if="raining" class="rescue-rain" aria-hidden="true">
        <img v-for="i in 22" :key="i" :src="sealed" :style="rainStyle(i)" alt="">
      </div>
      <div class="rescue-dialog-body">
        <button class="rescue-dismiss" type="button" :disabled="opening" :aria-label="t('关闭', 'Fechar')" autofocus @click="close">×</button>
        <div class="rescue-stack">
          <div v-if="opening || opened" class="rescue-halo" aria-hidden="true"></div>
          <div v-if="opened" class="rescue-burst" aria-hidden="true">
            <span class="rescue-rays"></span>
            <span class="rescue-ring"></span>
            <span class="rescue-ring rescue-ring-echo"></span>
            <span v-for="(style, index) in sparks" :key="index" class="rescue-spark" :style="style"></span>
          </div>
          <img v-for="i in (!opened ? Math.min(3, Math.max(0, pending.length - 1)) : 0)" :key="i"
               :src="sealed" class="rescue-behind" :style="{ '--depth': i }" alt="">
          <img :key="opened?.id ?? 'sealed'" class="rescue-envelope" :src="opened ? unsealed : sealed" alt="">
        </div>
        <div v-if="opened" class="rescue-reveal" aria-live="polite">
          <span>{{ t('恭喜你获得', 'Você ganhou') }}</span>
          <strong>{{ formatBrl(opened.amount_cents) }}</strong>
          <small>{{ t('已存入现金钱包', 'Creditado na carteira') }}</small>
        </div>
        <div v-else-if="active" class="rescue-caption">
          <strong>{{ active.platform_name }}</strong>
          <small>{{ t(pending.length + ' 个待拆', pending.length + ' para abrir') }}</small>
        </div>
        <p v-if="openError" role="alert">{{ t('暂时无法拆开，请重试', 'Não foi possível abrir. Tente novamente.') }}</p>
        <button v-if="!opened && active" class="rescue-action" type="button" :disabled="opening || raining" @click="open">
          {{ opening ? t('正在拆开…', 'Abrindo…') : t('拆开', 'Abrir') }}
        </button>
        <button v-else class="rescue-action" type="button" @click="active ? show(active) : close()">
          {{ active ? t('下一个红包', 'Próximo bônus') : t('完成', 'Concluir') }}
        </button>
        <button v-if="home" class="rescue-all" type="button" :disabled="opening" @click="go('/my-packets')">{{ t('查看全部', 'Ver todos') }}</button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.rescue-row time { display: block; color: var(--muted); font-size: 12px; }
.rescue-row > span { min-width: 0; overflow-wrap: anywhere; }
.rescue-page { display: grid; gap: 1rem; padding-block: 1rem 2rem; }
.rescue-list { padding: 1rem; border: 1px solid #d9a98870; border-radius: 1rem; }
.rescue-list h2 { margin: 0 0 .65rem; font-size: 1rem; }
.rescue-list p { margin: .5rem 0; }
.rescue-row { display: flex; align-items: center; gap: .7rem; padding: .55rem 0; border-top: 1px solid #d9a98845; }
.rescue-row > :last-child { margin-inline-start: auto; }
.rescue-row img { width: 32px; height: 42px; object-fit: contain; }
.rescue-pager { display: flex; justify-content: space-between; align-items: center; margin-top: .6rem; }
.rescue-dialog { max-width: min(350px, calc(100vw - 32px)); width: 100%; max-height: calc(100dvh - 28px); padding: 0; color: #fff5d7; border: 1px solid #c98a4c; border-radius: 1.45rem; background: #27090f; box-shadow: 0 1.5rem 5rem #210207ba, inset 0 0 0 3px #ffd38212; text-align: center; overflow: visible; }
.rescue-dialog::backdrop { background: #140609c7; }
.rescue-dialog-body { position: relative; isolation: isolate; display: grid; justify-items: center; gap: .65rem; padding: 1.65rem 1rem 1.25rem; max-height: calc(100dvh - 28px); overflow-x: hidden; overflow-y: auto; border-radius: inherit; background: radial-gradient(ellipse at 50% 20%, #76251e 0%, #450e17 43%, transparent 78%); }
.rescue-dismiss { position: absolute; top: .4rem; right: .5rem; min-width: 44px; min-height: 44px; background: transparent; color: #fff5d7; border: 0; font-size: 1.5rem; z-index: 4; }
.rescue-stack { position: relative; display: grid; place-items: center; width: min(200px, 56vw); height: min(226px, 34dvh); isolation: isolate; }
.rescue-stack img { position: absolute; width: 100%; height: 100%; object-fit: contain; filter: drop-shadow(0 .65rem 1rem #21040dbe); }
.rescue-envelope { z-index: 1; }
.rescue-behind { transform: translateX(calc(10px * var(--depth))) translateY(calc(-6px * var(--depth))) rotate(calc(7deg * var(--depth))); }
.rescue-caption strong, .rescue-caption small { display: block; }
.rescue-caption strong { font-size: 1.1rem; }
.rescue-caption small { color: #ffdcad; }
.rescue-halo, .rescue-burst { position: absolute; inset: 0; pointer-events: none; }
.rescue-halo { z-index: -1; inset: -26px -45px; opacity: 0; background: radial-gradient(ellipse at center, #ffc34b95 0%, #fa83183b 42%, transparent 69%); }
.is-charging .rescue-halo { animation: rescue-charge-glow .72s ease-in-out both; }
.is-charging .rescue-envelope { animation: rescue-charge .42s cubic-bezier(.3,.15,.2,1) both; }
.is-revealed .rescue-halo { animation: rescue-afterglow 1s ease-out both; }
.is-revealed .rescue-envelope { animation: rescue-envelope-open .62s cubic-bezier(.17,.85,.36,1) both; }
.rescue-rays, .rescue-ring, .rescue-spark { position: absolute; top: 46%; left: 50%; pointer-events: none; }
.rescue-rays { width: 280px; height: 280px; margin: -140px; background: repeating-conic-gradient(from 10deg, #ffd17b8c 0deg, #ffe1a05e 4deg, transparent 7deg 28deg); mask-image: radial-gradient(circle, #000 8%, #0009 36%, transparent 69%); animation: rescue-rays .96s ease-out both; }
.rescue-ring { width: 84px; height: 84px; margin: -42px; border: 1px solid #ffeda6; border-radius: 50%; box-shadow: 0 0 14px #ffb749b0, inset 0 0 9px #ffcb6570; animation: rescue-ring .69s ease-out both; }
.rescue-ring-echo { animation-delay: 90ms; border-color: #fbc06f90; }
.rescue-spark { width: var(--size); height: var(--size); margin: calc(var(--size) * -.5); border-radius: 2px; background: #ffd172; box-shadow: 0 0 9px #ffbd62d9; animation: rescue-spark .86s var(--delay) cubic-bezier(.12,.7,.27,1) both; }
.rescue-spark:nth-of-type(4n) { background: #fff7d4; clip-path: polygon(50% 0, 63% 36%, 100% 50%, 63% 63%, 50% 100%, 36% 63%, 0 50%, 36% 36%); }
.rescue-spark:nth-of-type(4n + 2) { background: #ff9a5f; border-radius: 50%; }
.rescue-reveal { display: grid; justify-items: center; gap: .2rem; color: #ffe1b5; animation: rescue-caption-in .38s .19s ease-out both; }
.rescue-reveal > span { font-size: .9rem; font-weight: 650; }
.rescue-reveal strong { display: block; font-size: clamp(1.8rem, 9vw, 2.65rem); line-height: 1.03; letter-spacing: -.055em; font-variant-numeric: tabular-nums; color: #ffe38a; text-shadow: 0 2px #85371a, 0 0 20px #ffbc4d75; animation: rescue-amount .52s .19s cubic-bezier(.17,.82,.3,1) both; }
.rescue-reveal small { color: #f8cf9a; }
.rescue-action { min-height: 44px; padding: .55rem 1.8rem; border: 1px solid #ffe5a4; border-radius: 99px; background: linear-gradient(180deg, #fff0a8, #eeb247); box-shadow: 0 .25rem .85rem #1b05084d, inset 0 1px #fff9d9; color: #572015; font-weight: 800; }
.rescue-action:disabled { opacity: .65; }
.is-revealed .rescue-action { animation: rescue-caption-in .3s .25s ease-out both; }
.rescue-all { color: inherit; background: transparent; border: 0; min-height: 34px; text-decoration: underline; }
.rescue-rain { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
.rescue-rain img { position: absolute; width: var(--size); top: 0; left: 0; animation: rescue-drop .77s var(--delay) ease-in both; }
.is-raining .rescue-stack { animation: rescue-gather 1.55s ease-out both; }
@keyframes rescue-drop { from { transform: translate(var(--from), -12vh) rotate(0); } 70% { opacity: 1; } to { transform: translate(calc(50vw - var(--size) / 2), 43vh) rotate(var(--spin)) scale(.45); opacity: 0; } }
@keyframes rescue-gather { 0%, 70% { opacity: 0; transform: scale(.6); } 90% { transform: scale(1.08); } to { opacity: 1; transform: scale(1); } }
@keyframes rescue-charge { 0% { transform: none; } 22% { transform: translateY(2px) rotate(-5deg) scale(.98); } 45% { transform: translateY(0) rotate(5deg) scale(1.02); } 68% { transform: translateY(-3px) rotate(-3deg) scale(1.035); } 84% { transform: translateY(-5px) rotate(2deg) scale(1.05); } 100% { transform: translateY(-6px) scale(1.06); } }
@keyframes rescue-charge-glow { from { opacity: .12; transform: scale(.68); } to { opacity: .72; transform: scale(.98); } }
@keyframes rescue-envelope-open { 0% { opacity: .15; transform: translateY(11px) scale(.82) rotateX(25deg); } 44% { opacity: 1; transform: translateY(-15px) scale(1.1) rotateX(0); } 76% { transform: translateY(2px) scale(.99); } 100% { opacity: 1; transform: none; } }
@keyframes rescue-afterglow { 0% { opacity: .4; transform: scale(.78); } 26% { opacity: 1; transform: scale(1.15); } 100% { opacity: .67; transform: scale(1); } }
@keyframes rescue-rays { 0% { opacity: 0; transform: scale(.4) rotate(-18deg); } 23% { opacity: .9; } 100% { opacity: .14; transform: scale(1.16) rotate(22deg); } }
@keyframes rescue-ring { 0% { opacity: 0; transform: scale(.45); } 19% { opacity: .95; } 100% { opacity: 0; transform: scale(3.25); } }
@keyframes rescue-spark { 0% { opacity: 0; transform: translate3d(0,0,0) rotate(0) scale(.45); } 17% { opacity: 1; } 70% { opacity: .8; } 100% { opacity: 0; transform: translate3d(var(--x),var(--y),0) rotate(var(--spin)) scale(.25); } }
@keyframes rescue-caption-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes rescue-amount { 0% { opacity: 0; transform: translateY(8px) scale(.8); } 58% { opacity: 1; transform: translateY(-2px) scale(1.075); } 100% { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .rescue-dialog * { animation: none !important; }
  .rescue-burst { display: none; }
  .is-revealed .rescue-halo { opacity: .5; }
}
</style>
