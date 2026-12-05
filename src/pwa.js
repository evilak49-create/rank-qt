import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

import { showNotice } from './feedback.js'

const base = '/api/v1/pwa'
const standaloneQuery = '(display-mode: standalone)'
export const qvipInstallSite = 'https://qvip.com/'
const otherAndroidBrowser = /; wv\)|SamsungBrowser\/|EdgA\/|OPR\/|Opera\/|Firefox\/|Vivaldi\/|UCBrowser\/|YaBrowser\/|HuaweiBrowser\/|MiuiBrowser\/|DuckDuckGo\/|VivoBrowser\/|HeyTapBrowser\/|Instagram|FBAN\/|FBAV\/|FB_IAB|MicroMessenger\/|GSA\/|TikTok|BytedanceWebview|Line\//i

export function isStandalone(displayMode, navigator) {
  return displayMode.matches || navigator.standalone === true
}

export function isRunningAsPwa() {
  return isStandalone(window.matchMedia(standaloneQuery), navigator)
}

export function showChromeInstallNoticeForAndroid(title, browser = navigator) {
  const { userAgent, userAgentData } = browser
  if (!/\bAndroid\b/.test(userAgent)) return false

  const chrome = /\bChrome\//.test(userAgent) && !otherAndroidBrowser.test(userAgent)
    && (!userAgentData?.brands?.length || userAgentData.brands.some(({ brand }) => brand === 'Google Chrome'))
  if (chrome) return false

  showNotice(title, '请使用谷歌浏览器打开本网站以获得完整功能。', 'info', { type: 'open-chrome' })
  return true
}

export function showPwaWithdrawalNotice(browser = navigator) {
  const title = '请在 PWA 中提现'
  if (!showChromeInstallNoticeForAndroid(title, browser)) {
    showNotice(title, '请先安装 QVIP PWA，再从主屏幕打开 QVIP 后申请提现。')
  }
}

export function chromeInstallIntent(locale) {
  const { href } = new URL(installationUrl('qvip.com', '', locale))
  return href.replace('https://', 'intent://') + '#Intent;scheme=https;package=com.android.chrome;end'
}

export function installationUrl(host, currentHost, locale) {
  if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/i.test(host) || host === currentHost) return null
  try {
    const target = new URL('https://' + host)
    if (target.hostname !== host.toLowerCase()) return null
    target.searchParams.set('install-pwa', '1')
    if (locale === 'zh-CN' || locale === 'pt-BR') target.searchParams.set('pwa-lang', locale)
    return target.href
  } catch {
    return null
  }
}

export function usePwa() {
  const displayMode = window.matchMedia(standaloneQuery)
  const standalone = ref(isStandalone(displayMode, navigator))
  const settings = shallowRef(null)
  const installPrompt = shallowRef(null)
  const controller = new AbortController()
  const events = { signal: controller.signal }
  const updateDisplay = () => { standalone.value = isStandalone(displayMode, navigator) }

  displayMode.addEventListener('change', updateDisplay, events)
  window.addEventListener('pageshow', updateDisplay, events)
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    installPrompt.value = event
  }, events)
  window.addEventListener('appinstalled', () => { installPrompt.value = null }, events)
  onBeforeUnmount(() => controller.abort())

  onMounted(async () => {
    try {
      const response = await fetch(base + '/config', { cache: 'no-store', credentials: 'omit', ...events })
      if (!response.ok) return
      const data = await response.json()
      if (typeof data.enabled !== 'boolean' || typeof data.host !== 'string' || !data.copy) return
      settings.value = data
      if (data.host !== location.hostname && !standalone.value) return

      addLink('manifest', base + '/manifest.webmanifest')
      addLink('apple-touch-icon', base + '/icons/apple.png?v=' + encodeURIComponent(data.icon_version))
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', data.theme_color)
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.register(base + '/worker.js', { scope: '/', updateViaCache: 'none' })
        registration.active?.postMessage('refresh-offline-page')
      }
    } catch {
      // Installation resources may be temporarily unavailable. The regular site still works.
    }
  })

  return { settings, standalone, installPrompt }
}

function addLink(rel, href) {
  const link = document.createElement('link')
  link.rel = rel
  link.href = href
  document.head.append(link)
}
