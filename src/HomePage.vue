
<script setup>
import EmptyState from './EmptyState.vue'
import { computed, onMounted, onUnmounted, reactive, ref, watch, watchEffect } from 'vue'
import { api, imageUrl } from './api'
import heroArt from './assets/home-banner-gold.jpg'
import brandLogo from './assets/qvip-wordmark.png'
import RescuePackets from './RescuePackets.vue'
import PlatformCard from './PlatformCard.vue'
import { icons } from './icons'
import { go } from './navigation'
import { useLocale } from './locale.js'
import './home.css'

const props = defineProps({ route: Object, member: Object, cardBindings: Map, language: String, copy: Object })
const emit = defineEmits(['language', 'refresh-member'])
const { t } = useLocale()
const blocks = reactive({
  banners: { path: '/content/banners', data: [], state: 'loading' },
  notice: { path: '/content/announcements/latest', data: null, state: 'loading' },
  featured: { path: '/platforms/featured', data: [], state: 'loading' },
  favorites: { path: '/platform-favorites', data: [], state: 'loading' },
})
const shortcuts = { bind: '/binding', cashback: '/cashback', rescue: '/my-packets', support: '/support' }
const languages = [
  { id: 'zh-CN', name: '简体中文' },
  { id: 'pt-BR', name: 'Português' },
]
const localeSheet = ref(null)
const currentLanguage = computed(() => languages.find(item => item.id === props.language))
const slide = ref(0)
const requestedDirection = ref('forward')
const slideDirection = ref('forward')
const dragOffset = ref(0)
const requestedOffset = ref(0)
const transitionOffset = ref(0)
const transitioning = ref(false)
const bannerSwipeActive = ref(false)
const pageVisible = ref(false)
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const motionAllowed = ref(!reduceMotion.matches)
const brokenBanners = ref(new Set())
const loadedBanners = ref(new Set())
const displayedBanner = ref(null)
const banners = computed(() => blocks.banners.data.filter(item => imageUrl(item.image_url)).slice(0, 5))
const bannerSources = computed(() => banners.value.map(item => imageUrl(item.image_url)))
const preloadSources = computed(() => [...new Set(bannerSources.value)])
const dragNeighbor = computed(() => {
  if (!dragOffset.value || !displayedBanner.value) return null
  const step = dragOffset.value < 0 ? 1 : -1
  const index = availableBannerIndex(step, displayedBanner.value.index)
  return index === null ? null : { source: bannerSources.value[index], step }
})
const showFallback = computed(() => blocks.banners.state !== 'loading' && !displayedBanner.value
  && bannerSources.value.every(source => brokenBanners.value.has(source)))
watchEffect(() => {
  const index = slide.value
  const source = bannerSources.value[index]
  if (transitioning.value || displayedBanner.value?.index === index || !loadedBanners.value.has(source)) return
  slideDirection.value = requestedDirection.value
  transitionOffset.value = requestedOffset.value
  transitioning.value = motionAllowed.value && displayedBanner.value?.source !== source
  displayedBanner.value = { item: banners.value[index], source, index }
})
const selection = computed(() => props.member && props.route.query.get('tab') === 'favorites' ? 'favorites' : 'featured')
const selectedBlock = computed(() => blocks[selection.value])
let touchStart

function updateBannerPlayback() {
  pageVisible.value = !document.hidden
  motionAllowed.value = !reduceMotion.matches
}

onMounted(() => {
  updateBannerPlayback()
  document.addEventListener('visibilitychange', updateBannerPlayback)
  reduceMotion.addEventListener('change', updateBannerPlayback)
})
onUnmounted(() => {
  document.removeEventListener('visibilitychange', updateBannerPlayback)
  reduceMotion.removeEventListener('change', updateBannerPlayback)
})

watch([displayedBanner, slide, transitioning, pageVisible, motionAllowed, bannerSwipeActive],
  ([displayed, requested, moving, visible, motion, swiping], _previous, onCleanup) => {
    if (displayed?.index !== requested || moving || !visible || !motion || swiping
      || bannerSources.value.filter(source => !brokenBanners.value.has(source)).length < 2) return
    const timer = window.setTimeout(() => changeSlide(1), 2500)
    onCleanup(() => window.clearTimeout(timer))
  },
)

function selectLanguage(id) {
  emit('language', id)
  localeSheet.value.close()
}

function availableBannerIndex(step, start = slide.value) {
  const count = banners.value.length
  for (let offset = 1; offset < count; offset++) {
    const index = (start + step * offset + count) % count
    if (!brokenBanners.value.has(bannerSources.value[index])) return index
  }
  return null
}

function changeSlide(step, offset = 0) {
  const index = availableBannerIndex(step)
  if (index !== null) selectSlide(index, step, offset)
}

function selectSlide(index, step = index > slide.value ? 1 : -1, offset = 0) {
  if (index === slide.value) return
  requestedDirection.value = step > 0 ? 'forward' : 'backward'
  requestedOffset.value = offset
  slide.value = index
}

function markBannerBroken(source) {
  brokenBanners.value.add(source)
  if (bannerSources.value[slide.value] === source) {
    slide.value = displayedBanner.value?.index
      ?? bannerSources.value.findIndex(url => !brokenBanners.value.has(url))
  }
}

function startSwipe(event) {
  if (event.touches.length !== 1 || !displayedBanner.value || transitioning.value || displayedBanner.value.index !== slide.value) return
  touchStart = event.touches[0]
  bannerSwipeActive.value = true
}

function trackSwipe(event) {
  if (!touchStart || event.touches.length !== 1 || !motionAllowed.value) return
  const { clientX, clientY } = event.touches[0]
  const delta = clientX - touchStart.clientX
  if (Math.abs(delta) <= Math.abs(clientY - touchStart.clientY)) return
  const next = availableBannerIndex(delta < 0 ? 1 : -1)
  if (next === null || !loadedBanners.value.has(bannerSources.value[next])) {
    dragOffset.value = 0
    return
  }
  const width = event.currentTarget.clientWidth
  dragOffset.value = Math.max(-width, Math.min(width, delta))
}

function cancelSwipe() {
  touchStart = null
  dragOffset.value = 0
  bannerSwipeActive.value = false
}

function endSwipe(event) {
  if (touchStart && event.changedTouches.length) {
    const { clientX, clientY } = event.changedTouches[0]
    const delta = clientX - touchStart.clientX
    if (Math.abs(delta) > Math.abs(clientY - touchStart.clientY)) {
      if (Math.abs(delta) > 8 && event.cancelable) event.preventDefault()
      if (Math.abs(delta) > 35) changeSlide(delta < 0 ? 1 : -1, dragOffset.value)
    }
  }
  cancelSwipe()
}

async function loadBlock(block) {
  block.state = 'loading'
  try {
    block.data = (await api(block.path)).data
    block.state = 'ready'
  } catch {
    block.state = 'error'
  }
}

function chooseFavorites() {
  const path = '/?tab=favorites'
  go(props.member ? path : '/login?' + new URLSearchParams({ next: path }))
}

for (const name of ['banners', 'notice', 'featured']) loadBlock(blocks[name])
watch(() => [props.route.key, props.member?.id], () => {
  if (selection.value === 'favorites') loadBlock(blocks.favorites)
}, { immediate: true })

import { watchNotice } from './feedback'
watchNotice(() => selectedBlock.value.state === 'error' ? copyTextForError() : '', () => selection.value === 'favorites' ? '收藏加载失败' : '推荐平台加载失败', 'error')
function copyTextForError() { return props.copy.error }
</script>

<template>
  <div class="home-gold">
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="#/" aria-label="QVIP.Com" @click.prevent="go('/')">
        <img :src="brandLogo" alt="" width="640" height="154">
      </a>
      <div class="header-actions" :class="{ 'header-actions-guest': !member }">
        <button v-if="!member" class="quiet header-auth" type="button" @click="go('/login')">{{ t('登录') }}</button>
        <button v-if="!member" class="primary header-auth" type="button" @click="go('/register')">{{ t('注册') }}</button>
        <button type="button" class="language-switch" aria-haspopup="dialog" :aria-label="copy.locale + ' · ' + currentLanguage.name"
                @click="localeSheet.showModal()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z"/></svg>
          <span class="header-language-name">{{ currentLanguage.name }}</span>
          <svg class="language-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
      </div>
    </div>
  </header>

  <main class="wrap">
    <h1 class="visually-hidden">{{ copy.title }}</h1>
    <section class="hero" :class="{ 'managed-banner': displayedBanner, 'banner-loading': !displayedBanner && !showFallback }" :aria-label="copy.slides">
      <button class="hero-area" :style="{ '--banner-drag': dragOffset + 'px', '--banner-start': transitionOffset + 'px' }"
              @touchstart.passive="startSwipe" @touchmove.passive="trackSwipe" @touchend="endSwipe" @touchcancel.passive="cancelSwipe"
              @click="go(displayedBanner?.item.target || '/platforms')" :aria-label="displayedBanner?.item.name || copy.browse">
        <img v-if="showFallback" class="hero-art hero-default" :src="heroArt" alt="">
        <img v-for="source in preloadSources" :key="source" :src="source" alt="" hidden
             @load="loadedBanners.add(source)" @error="markBannerBroken(source)">
        <img v-if="dragNeighbor" class="hero-art hero-managed banner-drag-neighbor" :src="dragNeighbor.source"
             :style="{ '--banner-neighbor': dragNeighbor.step * 100 + '%' }" alt="">
        <Transition :name="'banner-' + slideDirection" @after-enter="transitioning = false">
          <img v-if="displayedBanner" :key="displayedBanner.source" class="hero-art hero-managed" :src="displayedBanner.source" alt="">
        </Transition>
        <span v-if="showFallback" class="hero-content">
          <strong>{{ copy.heroLead }} <em>{{ copy.heroAccent }}</em></strong>
          <small>{{ copy.subtitle }}</small>
        </span>
      </button>
      <div v-if="displayedBanner && banners.length > 1" class="carousel" :aria-label="copy.slides">
        <button :aria-label="copy.previous" @click="changeSlide(-1)">‹</button>
        <button v-for="(item, index) in banners" :key="item.id" :aria-label="item.name"
                :aria-pressed="displayedBanner.index === index" :disabled="brokenBanners.has(bannerSources[index])"
                @click="selectSlide(index)"></button>
        <button :aria-label="copy.next" @click="changeSlide(1)">›</button>
      </div>
    </section>

    <button class="notice" @click="go('/announcements')">
      <strong>{{ copy.announcement }}</strong>
      <span>{{ blocks.notice.data?.title ?? (blocks.notice.state === 'error' ? copy.noticeError : blocks.notice.state === 'ready' ? copy.noticeEmpty : '') }}</span>
      <span class="arrow" aria-hidden="true">→</span>
    </button>

    <div class="shortcuts" :aria-label="copy.shortcuts">
      <button v-for="type in Object.keys(shortcuts)" :key="type" class="shortcut" :data-shortcut="type" @click="go(shortcuts[type])">
        <span class="tile-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path :d="icons[type === 'cashback' ? 'shop' : type === 'rescue' ? 'protection' : type]"/></svg></span>
        <strong>{{ copy[type] }}</strong>
      </button>
    </div>

    <section class="featured" :aria-label="copy.selection">
      <div class="selection-tabs" :aria-label="copy.selection">
        <button :aria-pressed="selection === 'featured'" @click="go('/')">{{ copy.recommended }}</button>
        <button :aria-pressed="selection === 'favorites'" @click="chooseFavorites">{{ copy.favorites }} <span aria-hidden="true">♡</span></button>
      </div>
      <div v-if="selectedBlock.state === 'ready' && selectedBlock.data.length" class="platform-grid">
        <PlatformCard v-for="platform in selection === 'featured' ? selectedBlock.data.slice(0, 10) : selectedBlock.data"
                      :key="platform.id" :platform-id="platform.id"
                      :cashback-binding-id="cardBindings?.get(String(platform.id))" :name="platform.name" :logo-url="platform.logo_url"
                      :rating="platform.rating" :rank="platform.featured_position"
                      :guarantee-amount="platform.guarantee_amount_brl" :max-rebate-percent="platform.estimated_rebate_percent ?? platform.max_rebate_percent"
                      :promotion-url="platform.promotion_url" :signed-in="Boolean(member)" inline-actions home />
      </div>
      <div v-else-if="selectedBlock.state === 'error'" class="state" role="status">
        <span>{{ copy.error }}</span>
        <button class="text-button" @click="loadBlock(selectedBlock)">{{ copy.retry }}</button>
      </div>
      <EmptyState v-else-if="selectedBlock.state === 'ready'" :message="selection === 'favorites' ? copy.noFavorites : copy.empty" />
    </section>
  </main>

  <RescuePackets v-if="member" :key="member.id" :member="member" home @refresh-member="emit('refresh-member')" />

  <dialog ref="localeSheet" class="locale-sheet" aria-labelledby="locale-title" @click.self="localeSheet.close()">
    <div class="locale-panel">
      <div class="locale-heading">
        <h2 id="locale-title">{{ copy.chooseLanguage }}</h2>
        <form method="dialog"><button class="locale-close" :aria-label="copy.close">×</button></form>
      </div>
      <button v-for="item in languages" :key="item.id" class="locale-option" :lang="item.id"
              :aria-pressed="language === item.id" @click="selectLanguage(item.id)">
        <span class="locale-mark" aria-hidden="true">
          <svg v-if="item.id === 'zh-CN'" viewBox="0 0 30 20">
            <path fill="#de2910" d="M0 0h30v20H0z"/>
            <g fill="#ffde00">
              <path d="m5 2 .71 2.18H8l-1.85 1.35.7 2.17L5 6.36 3.15 7.7l.7-2.17L2 4.18h2.29z"/>
              <path d="m10 1 .24.72H11l-.62.45.24.72-.62-.44-.62.44.24-.72L9 1.72h.76z" transform="rotate(25 10 2)"/>
              <path d="m12 3 .24.72H13l-.62.45.24.72-.62-.44-.62.44.24-.72L11 3.72h.76z" transform="rotate(40 12 4)"/>
              <path d="m12 6 .24.72H13l-.62.45.24.72-.62-.44-.62.44.24-.72L11 6.72h.76z" transform="rotate(15 12 7)"/>
              <path d="m10 8 .24.72H11l-.62.45.24.72-.62-.44-.62.44.24-.72L9 8.72h.76z" transform="rotate(35 10 9)"/>
            </g>
          </svg>
          <svg v-else viewBox="0 0 30 20">
            <path fill="#009c3b" d="M0 0h30v20H0z"/>
            <path fill="#ffdf00" d="m15 2.2 12.3 7.8L15 17.8 2.7 10z"/>
            <circle cx="15" cy="10" r="5.1" fill="#002776"/>
            <path fill="none" stroke="#fff" stroke-width="1.25" d="M10.1 9a14 14 0 0 1 9.4 3.4"/>
            <g fill="#fff">
              <circle cx="13" cy="11.5" r=".28"/><circle cx="14.7" cy="12.4" r=".31"/><circle cx="16.8" cy="11.9" r=".24"/>
              <circle cx="16.1" cy="8.2" r=".28"/><circle cx="17.5" cy="13" r=".25"/><circle cx="15.4" cy="13.8" r=".23"/>
            </g>
          </svg>
        </span>
        <strong>{{ item.name }}</strong>
        <span class="locale-check" aria-hidden="true">{{ language === item.id ? '✓' : '' }}</span>
      </button>
    </div>
  </dialog>
  </div>
</template>
