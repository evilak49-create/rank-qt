<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { notices, showNotice } from './feedback'
import { useLocale } from './locale.js'
import { go } from './navigation'
import { chromeInstallIntent, qvipInstallSite } from './pwa'

defineProps({ language: String })
const { locale, t } = useLocale()
const modal = ref(null)
const active = computed(() => notices.value[0])
const chromeFallback = ref(false)
const siteCopied = ref(false)
let validating = false

watch(active, notice => {
  chromeFallback.value = false
  siteCopied.value = false
  if (notice && modal.value && !modal.value.open) modal.value.showModal()
}, { flush: 'post', immediate: true })

function followAction(path) {
  modal.value.close()
  go(path)
}

async function copyInstallSite() {
  try {
    await navigator.clipboard.writeText(qvipInstallSite)
    siteCopied.value = true
  } catch {
    // The address remains visible for manual copying.
  }
}

function invalid(event) {
  if (!event.target.validationMessage) return
  event.preventDefault()
  if (validating) return
  validating = true
  setTimeout(() => { validating = false }, 0)
  const field = event.target.labels?.[0]?.textContent?.trim()
  const { validity } = event.target
  const message = locale.value !== 'pt-BR' ? event.target.validationMessage
    : validity.valueMissing ? 'Preencha este campo.'
      : validity.tooShort ? 'O valor informado está muito curto.'
        : validity.tooLong ? 'O valor informado está muito longo.'
          : 'Confira o formato e o valor informados.'
  showNotice(field || '请检查输入', message, 'error')
}

onMounted(() => document.addEventListener('invalid', invalid, true))
onUnmounted(() => document.removeEventListener('invalid', invalid, true))
</script>

<template>
  <Teleport to="body">
    <dialog ref="modal" class="feedback-modal" role="alertdialog" aria-labelledby="feedback-title" aria-describedby="feedback-text"
            @click.self="modal.close()" @close="notices.shift()">
      <div v-if="active" class="feedback-content" :data-tone="active.tone">
        <div class="feedback-symbol" aria-hidden="true">{{ active.tone === 'error' ? '!' : active.tone === 'success' ? '✓' : '✦' }}</div>
        <h2 id="feedback-title">{{ t(active.title) }}</h2>
        <p id="feedback-text">{{ t(active.text) }}</p>
        <template v-if="active.action?.type === 'open-chrome'">
          <form method="dialog" class="feedback-chrome-actions">
            <button class="feedback-cancel" autofocus>{{ t('取消') }}</button>
            <a class="primary" :href="chromeInstallIntent(locale)" @click="chromeFallback = true">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                <path fill="#EA4335" d="M12 12 2 6a11.55 11.55 0 0 1 20 0H12z"/>
                <path fill="#34A853" d="M12 12v12A11.55 11.55 0 0 1 2 6l5 8.7z"/>
                <path fill="#FBBC05" d="M12 12 22 6a11.55 11.55 0 0 1-10 18l5-8.7L12 6z"/>
                <circle cx="12" cy="12" r="5.6" fill="#fff"/>
                <circle cx="12" cy="12" r="4.7" fill="#4285F4"/>
              </svg>
              {{ t('在 Chrome 中打开') }}
            </a>
          </form>
          <p v-if="chromeFallback" class="feedback-chrome-fallback">
            {{ t('如果 Chrome 未打开，请手动在 Chrome 中访问') }} <span>{{ qvipInstallSite }}</span>
            <button type="button" @click="copyInstallSite">{{ t('复制网址') }}</button>
            <span v-if="siteCopied" role="status">{{ t('网址已复制') }}</span>
          </p>
        </template>
        <a v-else-if="active.action" class="feedback-link" :href="'#' + active.action.path"
           @click.prevent="followAction(active.action.path)">{{ t(active.action.label) }}</a>
        <form v-if="active.action?.type !== 'open-chrome'" method="dialog">
          <button class="primary" autofocus>{{ language === 'pt-BR' ? 'OK' : '确定' }}</button>
        </form>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.feedback-modal { width: min(360px, calc(100% - 40px)); padding: 0; border: 1px solid var(--line-strong); border-radius: 19px; color: var(--text); background: var(--surface); box-shadow: 0 20px 65px var(--shadow); }
.feedback-modal::backdrop { background: var(--scrim); backdrop-filter: blur(3px); }
.feedback-content { display: grid; gap: 10px; justify-items: center; padding: 21px; text-align: center; background: radial-gradient(ellipse at top, var(--surface-highlight), transparent 70%); }
.feedback-symbol { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; background: var(--surface-highlight); color: var(--accent); font-size: 21px; font-weight: 800; }
[data-tone="error"] .feedback-symbol { background: var(--danger-surface); color: var(--danger); }
[data-tone="success"] .feedback-symbol { background: var(--success-surface); color: var(--success); }
.feedback-content h2 { margin: 0; font-size: 19px; overflow-wrap: anywhere; }
.feedback-content p { margin: 0; color: var(--muted); font-size: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.feedback-link { color: var(--highlight); text-decoration: underline; }
.feedback-content form { width: 100%; margin-top: 3px; }
.feedback-content button { width: 100%; }
.feedback-chrome-actions { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px; }
.feedback-chrome-actions .primary { gap: 6px; padding-inline: 7px; font-size: 13px; }
.feedback-chrome-actions svg { flex: none; border-radius: 50%; background: white; }
.feedback-cancel { min-height: 44px; padding-inline: 7px; border: 1px solid var(--line-strong); border-radius: 9px; color: var(--text); background: var(--surface); font-size: 13px; }
.feedback-chrome-fallback span { user-select: text; }
.feedback-chrome-fallback button { width: auto; min-height: 44px; padding-inline: 6px; color: var(--highlight); text-decoration: underline; }
</style>
