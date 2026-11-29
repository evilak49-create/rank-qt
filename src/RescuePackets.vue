<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { api } from './api'
import { go } from './navigation'
import { useLocale } from './locale.js'
import { formatBrl } from './money'
import HomeRedPacketEntry from './HomeRedPacketEntry.vue'
import sealed from './assets/reward-envelope-sealed.png'
import unsealed from './assets/reward-envelope-unsealed.png'

defineOptions({ inheritAttrs: false })
const props = defineProps({ member: Object, home: Boolean })
const emit = defineEmits(['refresh-member'])
const { locale, t } = useLocale()
const pending = ref([])
const records = ref(null)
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
    const response = await api(props.home ? '/rescue-packets?pending_only=1' : '/rescue-packets?page=' + targetPage, {
      signal: request.signal, background: true,
    })
    if (request.signal.aborted || version !== requestVersion) return
    pending.value = response.pending
    if (!props.home) {
      records.value = response.records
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
  ++requestVersion
  try {
    const { data } = await api('/rescue-packets/' + id + '/open', { method: 'POST', signal: request.signal, background: true })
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

function onVisibility() {
  if (!document.hidden) load(page, true)
}

function formattedDate(value) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

onMounted(() => {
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
  <div v-if="!home" class="rescue-page">
    <p v-if="loading" role="status">{{ t('正在加载…', 'Carregando…') }}</p>
    <button v-else-if="loadError" type="button" class="text-button" @click="load()">{{ t('重新加载红包', 'Tentar carregar novamente') }}</button>
    <template v-else>
      <section class="rescue-list" aria-labelledby="rescue-pending">
        <h2 id="rescue-pending">{{ t('待拆红包', 'Bônus para abrir') }}</h2>
        <p v-if="!pending.length">{{ t('暂无待拆红包', 'Nenhum bônus para abrir') }}</p>
        <div v-for="packet in pending" :key="packet.id" class="rescue-row">
          <img :src="sealed" alt="">
          <strong>{{ packet.platform_name }}</strong>
          <button class="primary" type="button" @click="show(packet)">{{ t('拆开', 'Abrir') }}</button>
        </div>
      </section>
      <section class="rescue-list" aria-labelledby="rescue-credits">
        <h2 id="rescue-credits">{{ t('入账记录', 'Histórico de créditos') }}</h2>
        <p v-if="!records?.data?.length">{{ t('暂无入账记录', 'Nenhum crédito registrado') }}</p>
        <div v-for="packet in records?.data" :key="packet.id" class="rescue-row">
          <span><strong>{{ packet.platform_name }}</strong><small>{{ formattedDate(packet.opened_at) }}</small></span>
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
    <dialog ref="dialog" class="rescue-dialog" :class="{ 'is-raining': raining }" :aria-label="t('我的红包')"
            @close="onClose" @cancel.prevent="close">
      <div v-if="raining" class="rescue-rain" aria-hidden="true">
        <img v-for="i in 22" :key="i" :src="sealed" :style="rainStyle(i)" alt="">
      </div>
      <div class="rescue-dialog-body">
        <button class="rescue-dismiss" type="button" :disabled="opening" :aria-label="t('关闭', 'Fechar')" autofocus @click="close">×</button>
        <div class="rescue-stack">
          <img v-for="i in (!opened ? Math.min(3, Math.max(0, pending.length - 1)) : 0)" :key="i"
               :src="sealed" class="rescue-behind" :style="{ '--depth': i }" alt="">
          <img :key="opened?.id ?? 'sealed'" :src="opened ? unsealed : sealed" alt="" :class="{ 'rescue-unsealed': opened, 'rescue-opening': opening }">
        </div>
        <div v-if="opened" class="rescue-reveal" aria-live="polite">
          <strong>{{ t('恭喜你获得 ' + formatBrl(opened.amount_cents), 'Você ganhou ' + formatBrl(opened.amount_cents)) }}</strong>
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
.rescue-row small { display: block; }
.rescue-page { display: grid; gap: 1rem; padding-block: 1rem 2rem; }
.rescue-list { padding: 1rem; border: 1px solid #d9a98870; border-radius: 1rem; }
.rescue-list h2 { margin: 0 0 .65rem; font-size: 1rem; }
.rescue-list p { margin: .5rem 0; }
.rescue-row { display: flex; align-items: center; gap: .7rem; padding: .55rem 0; border-top: 1px solid #d9a98845; }
.rescue-row > :last-child { margin-inline-start: auto; }
.rescue-row img { width: 32px; height: 42px; object-fit: contain; }
.rescue-pager { display: flex; justify-content: space-between; align-items: center; margin-top: .6rem; }
.rescue-dialog { max-width: min(350px, calc(100vw - 32px)); width: 100%; max-height: calc(100dvh - 28px); padding: 0; color: #fff5d7; border: 1px solid #dfb77e; border-radius: 1.4rem; background: radial-gradient(ellipse at top, #81211e, #421014 75%); text-align: center; overflow: visible; }
.rescue-dialog::backdrop { background: #160809b8; }
.rescue-dialog-body { position: relative; display: grid; justify-items: center; gap: .6rem; padding: 1.75rem 1rem 1.25rem; max-height: calc(100dvh - 28px); overflow: auto; }
.rescue-dismiss { position: absolute; top: .4rem; right: .5rem; min-width: 44px; min-height: 44px; background: transparent; color: #fff5d7; border: 0; font-size: 1.5rem; z-index: 2; }
.rescue-stack { position: relative; display: grid; place-items: center; width: min(190px, 55vw); height: min(235px, 34dvh); isolation: isolate; }
.rescue-stack img { position: absolute; width: 100%; height: 100%; object-fit: contain; filter: drop-shadow(0 .65rem 1rem #260704a0); }
.rescue-behind { transform: translateX(calc(10px * var(--depth))) translateY(calc(-7px * var(--depth))) rotate(calc(7deg * var(--depth))); z-index: -1; }
.rescue-caption strong, .rescue-reveal strong { display: block; font-size: 1.15rem; }
.rescue-reveal { animation: rescue-appear .32s ease-out both; }
.rescue-reveal strong { font-size: clamp(1.1rem, 6vw, 1.6rem); color: #ffdb83; }
.rescue-unsealed { animation: rescue-unseal .48s cubic-bezier(.2,.75,.4,1.2) both; }
.rescue-opening { animation: rescue-wiggle .5s ease-in-out infinite; }
.rescue-action { min-height: 44px; padding: .55rem 1.6rem; border: 0; border-radius: 99px; background: #ffdb83; color: #652019; font-weight: 800; }
.rescue-action:disabled { opacity: .65; }
.rescue-all { color: inherit; background: transparent; border: 0; min-height: 34px; text-decoration: underline; }
.rescue-rain { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
.rescue-rain img { position: absolute; width: var(--size); top: 0; left: 0; animation: rescue-drop .77s var(--delay) ease-in both; }
.is-raining .rescue-stack { animation: rescue-gather 1.55s ease-out both; }
@keyframes rescue-drop { from { transform: translate(var(--from), -12vh) rotate(0); } 70% { opacity: 1; } to { transform: translate(calc(50vw - var(--size) / 2), 43vh) rotate(var(--spin)) scale(.45); opacity: 0; } }
@keyframes rescue-gather { 0%, 70% { opacity: 0; transform: scale(.6); } 90% { transform: scale(1.08); } to { opacity: 1; transform: scale(1); } }
@keyframes rescue-unseal { from { opacity: .5; transform: translateY(8px) scale(.86); } to { opacity: 1; transform: none; } }
@keyframes rescue-appear { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes rescue-wiggle { 25% { transform: rotate(-4deg); } 75% { transform: rotate(4deg); } }
@media (prefers-reduced-motion: reduce) { .rescue-dialog * { animation: none !important; } }
</style>
