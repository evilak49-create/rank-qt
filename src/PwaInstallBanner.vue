<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { installationUrl, showChromeInstallNoticeForAndroid } from './pwa'

const props = defineProps({
  settings: Object, locale: String, prompt: Object, homeReady: Boolean, reminderSeen: Boolean,
})
const emit = defineEmits(['consume-prompt', 'dismiss', 'reminder-seen'])
const dialog = ref(null)
const reminder = ref(false)
const portuguese = computed(() => props.locale === 'pt-BR')
const copy = computed(() => props.settings?.copy[props.locale])
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const android = /Android/.test(navigator.userAgent)
const iosInstallHere = computed(() => props.settings?.host === location.hostname)
const appIcon = computed(() => '/api/v1/pwa/icons/apple.png?v=' + encodeURIComponent(props.settings?.icon_version ?? ''))
const redirectedForInstall = new URLSearchParams(location.search).get('install-pwa') === '1'
const canRemind = computed(() => props.homeReady && !props.reminderSeen && !redirectedForInstall
  && Boolean(props.settings?.enabled && copy.value))
const instructions = computed(() => {
  if (android) return portuguese.value
    ? 'No Chrome, abra o menu ⋮, toque em “Instalar e criar atalho” ou “Instalar app” e confirme a instalação.'
    : '在 Chrome 打开右上角 ⋮ 菜单，选择「安装并创建快捷方式」或「安装应用」，再确认安装。'
  return portuguese.value
    ? 'Abra o menu do navegador e procure a opção de instalar o QVIP.'
    : '打开浏览器菜单，找到安装 QVIP 的选项。'
})

async function install() {
  emit('reminder-seen')
  if (showChromeInstallNoticeForAndroid('安装 QVIP')) {
    if (dialog.value?.open) dialog.value.close()
    return
  }
  if (reminder.value) dialog.value?.close()
  const target = installationUrl(props.settings.host, location.hostname, props.locale)
  if (target) {
    location.assign(target)
    return
  }
  if (props.prompt && !ios) {
    const prompt = props.prompt
    emit('consume-prompt')
    try {
      const { outcome } = await prompt.prompt()
      if (outcome === 'accepted') dialog.value?.close()
      return
    } catch {
      // The browser can withdraw its install prompt. Show its manual path instead.
    }
  }
  await showInstructions()
}

async function showInstructions() {
  reminder.value = false
  await nextTick()
  if (dialog.value && !dialog.value.open) dialog.value.showModal()
}

function showAfterRedirect() {
  if (!props.settings?.enabled || props.settings.host !== location.hostname || !dialog.value) return
  const url = new URL(location.href)
  if (url.searchParams.get('install-pwa') !== '1') return
  url.searchParams.delete('install-pwa')
  url.searchParams.delete('pwa-lang')
  history.replaceState(history.state, '', url)
  emit('reminder-seen')
  showInstructions()
}

watch(canRemind, (eligible, _, onCleanup) => {
  if (!eligible) return
  const timer = window.setTimeout(async () => {
    const mobile = window.matchMedia('(max-width: 767px) and (pointer: coarse)').matches
    if (!mobile || !navigator.onLine || document.querySelector('dialog:modal')) return
    reminder.value = true
    await nextTick()
    if (!canRemind.value || !dialog.value || document.querySelector('dialog:modal')) return
    dialog.value.showModal()
    emit('reminder-seen')
  }, 1100)
  onCleanup(() => window.clearTimeout(timer))
}, { immediate: true })
watch(() => props.homeReady, ready => {
  if (!ready && reminder.value) dialog.value?.close()
})

onMounted(showAfterRedirect)
watch(() => props.settings, showAfterRedirect, { flush: 'post' })
</script>

<template>
  <div v-if="settings?.enabled && copy" class="pwa-banner">
    <div class="wrap pwa-banner-inner">
      <p>{{ copy.message }}</p>
      <div class="pwa-banner-actions">
        <button type="button" @click="install">{{ copy.button }}</button>
        <button type="button" class="pwa-banner-dismiss"
                :aria-label="portuguese ? 'Fechar aviso de instalação' : '关闭安装提示'"
                @click="emit('dismiss')">×</button>
      </div>
    </div>
    <dialog ref="dialog" class="pwa-install-dialog" :class="{ 'pwa-reminder-dialog': reminder && !ios, 'pwa-ios-dialog': ios }"
            aria-labelledby="pwa-install-title" aria-describedby="pwa-install-description" @click.self="dialog.close()">
      <section v-if="ios">
        <header class="pwa-ios-header">
          <h2 id="pwa-install-title" tabindex="-1" autofocus>{{ portuguese ? 'Instale o aplicativo' : '安装应用' }}</h2>
          <button type="button" class="pwa-ios-close" :aria-label="portuguese ? 'Fechar' : '关闭'" @click="dialog.close()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </header>
        <div class="pwa-ios-app">
          <img :src="appIcon" width="48" height="48" alt="">
          <div><strong>QVIP.COM</strong><span>{{ settings.host }}</span></div>
        </div>
        <ol v-if="iosInstallHere" id="pwa-install-description" class="pwa-ios-steps">
          <li>
            {{ portuguese ? 'No Safari, toque em' : '在 Safari 中点击' }}
            <span class="pwa-ios-control">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9H5v12h14V9h-3M12 15V2m-4 4 4-4 4 4"/></svg>
              {{ portuguese ? 'Compartilhar' : '分享' }}
            </span>
            {{ portuguese ? 'na barra ou no menu' : '，也可从菜单' }}
            <svg class="pwa-ios-menu" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"/><path d="M8 12h.01m4 0h.01m4 0h.01"/>
            </svg>
            {{ portuguese ? '.' : '中选择「分享」。' }}
          </li>
          <li>
            {{ portuguese ? 'Role e selecione' : '向下滚动，选择' }}
            <strong class="pwa-ios-option">{{ portuguese ? 'Adicionar à Tela de Início' : '添加到主屏幕' }}</strong>.
          </li>
          <li>
            {{ portuguese ? 'Ative “Abrir como App da Web” se aparecer. Toque em “Adicionar” e abra' : '如出现「作为网页 App 打开」，请保持开启。点「添加」，再从主屏幕打开' }}
            <span class="pwa-ios-control"><img :src="appIcon" width="24" height="24" alt="">QVIP</span>{{ portuguese ? ' na tela de início.' : '。' }}
          </li>
        </ol>
        <template v-else>
          <p id="pwa-install-description">{{ copy.message }}</p>
          <button type="button" class="pwa-ios-continue" @click="install">{{ copy.button }}</button>
        </template>
      </section>
      <section v-else>
        <h2 id="pwa-install-title" :tabindex="reminder ? -1 : undefined" :autofocus="reminder">{{ portuguese ? 'Instalar QVIP' : '安装 QVIP' }}</h2>
        <p id="pwa-install-description">{{ reminder ? copy.message : instructions }}</p>
        <div v-if="reminder" class="pwa-reminder-actions">
          <button type="button" class="pwa-reminder-cancel" @click="dialog.close()">{{ portuguese ? 'Cancelar' : '取消' }}</button>
          <button type="button" class="pwa-reminder-install" @click="install">{{ portuguese ? 'Instalar' : '安装' }}</button>
        </div>
        <template v-else>
          <button v-if="prompt && !ios" type="button" class="pwa-guide-install" @click="install">{{ copy.button }}</button>
          <button type="button" class="quiet" @click="dialog.close()">{{ portuguese ? 'Fechar' : '关闭' }}</button>
        </template>
      </section>
    </dialog>
  </div>
</template>

<style scoped>
.pwa-banner { padding-top: env(safe-area-inset-top); background: #261e13; color: #fff4dc; border-bottom: 1px solid #5f4a2e; }
.pwa-banner + :global(.home-gold .site-header), .pwa-banner + :global(.page-topbar) { padding-top: 0; }
.pwa-banner-inner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-block: 7px; }
.pwa-banner p { margin: 0; font-size: .875rem; overflow-wrap: anywhere; }
.pwa-banner-actions > button:first-child, .pwa-guide-install { min-height: 40px; padding-inline: 12px; border: 0; border-radius: 8px; color: #211507; background: #f5c66e; font-weight: 700; }
.pwa-banner-actions { display: flex; flex: 0 1 auto; align-items: center; gap: 4px; max-width: 62%; min-width: 0; }
.pwa-banner-actions > button:first-child { min-width: 0; overflow-wrap: anywhere; }
.pwa-banner-dismiss {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  color: #fff4dc;
  font-size: 23px;
  line-height: 1;
}
.pwa-banner-dismiss:hover, .pwa-banner-dismiss:focus-visible { background: #45351f; }
.pwa-install-dialog { width: min(calc(100% - 32px), 420px); padding: 0; border: 1px solid #5f4a2e; border-radius: 14px; background: #18181b; color: #fafafa; }
.pwa-install-dialog::backdrop { background: #000b; }
.pwa-install-dialog section { padding: 20px; }
.pwa-install-dialog h2 { margin: 0 0 12px; font-size: 1.15rem; }
.pwa-install-dialog p { margin-bottom: 16px; line-height: 1.6; }
.pwa-install-dialog button + button { margin-inline-start: 8px; }
.pwa-reminder-dialog {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 580px);
  max-width: 100%;
  max-height: 100dvh;
  background: #1c1817;
  border-color: #72502b;
  border-bottom: 0;
  border-radius: 23px 23px 0 0;
}
.pwa-reminder-dialog::backdrop { background: #0706089e; }
.pwa-reminder-dialog section { padding: 24px 20px calc(20px + env(safe-area-inset-bottom)); }
.pwa-reminder-dialog h2 { color: #fff4df; }
.pwa-reminder-dialog h2:focus { outline: none; }
.pwa-reminder-dialog p { color: #e1d3c2; }
.pwa-reminder-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 20px; }
.pwa-reminder-actions button { min-height: 48px; padding: 10px 12px; border-radius: 11px; font-weight: 750; }
.pwa-reminder-actions button + button { margin-inline-start: 0; }
.pwa-reminder-cancel { background: #292525; border: 1px solid #575053; color: #fff4df; }
.pwa-reminder-install { background: #f5c66e; color: #211507; }
.pwa-ios-dialog {
  position: fixed;
  inset: auto 0 0;
  margin: 0 auto;
  width: min(100%, 520px);
  max-width: 100%;
  max-height: calc(100vh - env(safe-area-inset-top));
  max-height: calc(100dvh - env(safe-area-inset-top));
  border: 0;
  border-radius: 24px 24px 0 0;
  background: #fff;
  color: #10131a;
}
.pwa-ios-dialog section { padding: 18px clamp(16px, 5vw, 26px) calc(24px + env(safe-area-inset-bottom)); }
.pwa-ios-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 20px; }
.pwa-ios-header h2 { margin: 0; font-size: 1.2rem; font-weight: 800; }
.pwa-ios-header h2:focus { outline: none; }
.pwa-ios-close {
  display: grid;
  place-items: center;
  flex: 0 0 44px;
  height: 44px;
  margin-inline-end: -8px;
  border-radius: 8px;
  color: inherit;
}
.pwa-ios-close:focus-visible, .pwa-ios-close:hover { background: #edf0f4; }
.pwa-ios-close svg, .pwa-ios-steps svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.pwa-ios-app {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 18px;
  border: 1px solid #dedfe3;
  border-radius: 12px;
}
.pwa-ios-app img, .pwa-ios-control img { flex: none; border-radius: 23%; object-fit: cover; }
.pwa-ios-app strong, .pwa-ios-app span { display: block; overflow-wrap: anywhere; }
.pwa-ios-app span { margin-top: 3px; color: #4a505b; font-size: .875rem; }
.pwa-ios-steps { display: grid; gap: 21px; margin: 23px 0 0; padding-inline-start: 1.55rem; font-size: .95rem; line-height: 1.55; }
.pwa-ios-steps li { padding-inline-start: 4px; }
.pwa-ios-steps li::marker { font-weight: 800; }
.pwa-ios-control { display: inline-flex; align-items: center; gap: 4px; vertical-align: middle; white-space: nowrap; }
.pwa-ios-steps svg { color: #0877c0; }
.pwa-ios-menu { vertical-align: middle; }
.pwa-ios-option { display: inline-block; padding: 1px 5px; border: 1px solid #dedfe3; border-radius: 5px; background: #f6f7f8; font-weight: 650; }
.pwa-ios-app + p { margin-top: 16px; }
.pwa-ios-continue { width: 100%; min-height: 48px; padding: 10px 12px; border-radius: 10px; background: #f5c66e; color: #211507; font-weight: 750; overflow-wrap: anywhere; }
@media (prefers-reduced-motion: no-preference) {
  :is(.pwa-reminder-dialog, .pwa-ios-dialog)[open] { animation: pwa-reminder-enter 260ms cubic-bezier(.18, .72, .26, 1) both; }
  @keyframes pwa-reminder-enter { from { transform: translateY(100%); } to { transform: translateY(0); } }
}
</style>
