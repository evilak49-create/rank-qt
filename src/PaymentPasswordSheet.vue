<script setup>
import { computed, ref, watch } from 'vue'
import { api } from './api'
import { useLocale } from './locale'
import { cancelled, paymentRequest } from './paymentPassword'
import { isRunningAsPwa, showPwaWithdrawalNotice } from './pwa'

const withdrawalEndpoints = new Set(['/cash-wallet/withdrawals', '/pix-withdrawals'])

const props = defineProps({ scope: String })
const { t } = useLocale()
const dialog = ref(null)
const stage = ref('loading')
const pinInput = ref(null)
const pin = ref('')
const login = ref('')
const current = ref('')
const confirmation = ref('')
const error = ref('')
const busy = ref(false)
let controller
let spending = false

const title = computed(() => ({
  setup: t('设置支付密码', 'Criar senha de pagamento'),
  change: t('修改支付密码', 'Alterar senha de pagamento'),
  confirm: t('确认支付密码', 'Confirme a nova senha de pagamento'),
  verify: t('验证支付密码', 'Confirme sua senha de pagamento'),
})[stage.value] || t('支付密码', 'Senha de pagamento'))
const simpleStage = computed(() => ['setup', 'confirm', 'verify'].includes(stage.value))
const enteredDigits = computed(() => stage.value === 'confirm' ? confirmation.value : pin.value)
const complete = computed(() => simpleStage.value
  ? enteredDigits.value.length === 6
  : !!login.value && current.value.length === 6 && pin.value.length === 6 && pin.value === confirmation.value)
const submitLabel = computed(() => ({
  verify: t('确认并提交', 'Confirmar e enviar'),
})[stage.value] || t('保存支付密码', 'Salvar senha de pagamento'))

function clearFields() {
  pin.value = login.value = current.value = confirmation.value = ''
}

function finish(result, failure) {
  const pending = paymentRequest.value
  if (!pending) return
  controller?.abort()
  paymentRequest.value = null
  clearFields()
  busy.value = false
  spending = false
  dialog.value?.close()
  if (failure) pending.reject(failure)
  else pending.resolve(result)
}

function close(force = false) {
  if (!busy.value || force) finish(null, Object.assign(cancelled(), { submitted: spending }))
}

async function loadStatus() {
  stage.value = 'loading'
  error.value = ''
  const signal = controller.signal
  try {
    const { data } = await api('/payment-password', { background: true, fresh: true, signal })
    if (!signal.aborted) stage.value = data.is_set ? (paymentRequest.value.path ? 'verify' : 'change') : 'setup'
  } catch {
    if (!signal.aborted) {
      stage.value = 'error'
      error.value = t('无法读取支付密码状态，请重试。', 'Não foi possível consultar a senha. Tente novamente.')
    }
  }
}

watch(paymentRequest, pending => {
  if (!pending) return
  clearFields()
  controller = new AbortController()
  dialog.value.showModal()
  loadStatus()
}, { flush: 'post' })
watch(() => props.scope, () => close(true))
watch(stage, () => pinInput.value?.focus(), { flush: 'post' })

async function submit() {
  if (busy.value || !complete.value) return
  error.value = ''
  if (stage.value === 'setup') return
  if (stage.value === 'confirm' && pin.value !== confirmation.value) {
    confirmation.value = ''
    error.value = t('两次输入的支付密码不同，请再确认。', 'As senhas são diferentes. Confirme novamente.')
    pinInput.value?.focus()
    return
  }
  const pending = paymentRequest.value
  const verification = stage.value === 'verify'
  if (verification && withdrawalEndpoints.has(pending.path) && !isRunningAsPwa()) {
    close(true)
    showPwaWithdrawalNotice()
    return
  }
  const changing = stage.value === 'change'
  const signal = controller.signal
  busy.value = true
  try {
    if (verification) {
      spending = true
      const result = await api(pending.path, { body: { ...pending.body, payment_password: pin.value }, signal, background: true })
      if (!signal.aborted) finish(result)
    } else {
      await api('/payment-password', { method: 'PUT', signal, background: true, body: {
        payment_password: pin.value, payment_password_confirmation: confirmation.value,
        ...(changing ? { password: login.value, current_payment_password: current.value } : {}),
      } })
      if (signal.aborted) return
      clearFields()
      if (pending.path) stage.value = 'verify'
      else finish(true)
    }
  } catch (failure) {
    if (signal.aborted) return
    if (changing || verification) pin.value = ''
    confirmation.value = ''
    if (verification && failure.code === 'payment_password_not_set') {
      stage.value = 'setup'
    } else if (verification && failure.code === 'payment_password_invalid') {
      error.value = t('支付密码错误，请重试。', 'Senha de pagamento incorreta. Tente novamente.')
    } else if (failure.status === 429 && (!verification || failure.code === 'payment_password_locked')) {
      error.value = t('尝试次数过多，请稍后再试。', 'Muitas tentativas. Tente novamente mais tarde.')
    } else if (!verification && !changing && failure.errors?.password) {
      clearFields()
      await loadStatus()
    } else if (changing && failure.errors?.password) {
      login.value = ''
      error.value = t('请核对登录密码。', 'Confira sua senha de acesso.')
    } else if (!verification && failure.errors?.current_payment_password) {
      current.value = ''
      error.value = t('请核对当前支付密码。', 'Confira sua senha de pagamento atual.')
    } else if (!verification) {
      error.value = t('无法保存支付密码，请重新确认后重试。', 'Não foi possível salvar a senha. Confira os dados e tente novamente.')
    } else {
      finish(null, failure)
    }
  } finally {
    if (!signal.aborted) {
      busy.value = false
      spending = false
      if (simpleStage.value && error.value) pinInput.value?.focus()
    }
  }
}

const onlyDigits = event => {
  const cleaned = event.target.value.replace(/[^0-9]/g, '').slice(0, 6)
  event.target.value = cleaned
  return cleaned
}

function inputPin(event) {
  error.value = ''
  const digits = onlyDigits(event)
  if (stage.value === 'confirm') {
    confirmation.value = digits
  } else {
    pin.value = digits
    if (stage.value === 'setup' && digits.length === 6) stage.value = 'confirm'
  }
}

function editPin() {
  pin.value = confirmation.value = ''
  error.value = ''
  stage.value = 'setup'
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="payment-sheet" aria-labelledby="payment-sheet-title" @cancel.prevent="close()" @click.self="close()">
      <section class="payment-panel stack">
        <header>
          <h2 id="payment-sheet-title">{{ title }}</h2>
          <button type="button" class="close" :aria-label="t('关闭', 'Fechar')" :disabled="busy" @click="close()">×</button>
        </header>
        <p v-if="stage === 'loading'" role="status">{{ t('正在加载…', 'Carregando…') }}</p>
        <p v-if="error" class="payment-error" role="alert">{{ error }}</p>
        <button v-if="stage === 'error'" type="button" class="primary" @click="loadStatus">{{ t('重试', 'Tentar novamente') }}</button>
        <form v-if="simpleStage" class="stack" novalidate @submit.prevent="submit">
          <p class="muted">{{ stage === 'confirm' ? t('请再次输入刚才的 6 位数字。', 'Digite novamente os 6 dígitos.') : t('请输入 6 位数字。', 'Digite 6 dígitos.') }}</p>
          <div class="pin-entry">
            <div class="pin-boxes" aria-hidden="true">
              <span v-for="slot in 6" :key="slot" :class="{ filled: slot <= enteredDigits.length, next: slot === enteredDigits.length + 1 }">{{ slot <= enteredDigits.length ? '•' : '' }}</span>
            </div>
            <input ref="pinInput" :value="enteredDigits" :aria-label="title"
                   type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="inputPin">
          </div>
          <button v-if="stage !== 'setup'" class="primary" :disabled="busy || !complete">{{ submitLabel }}</button>
          <button v-if="stage === 'confirm'" type="button" class="quiet" :disabled="busy" @click="editPin">{{ t('上一步', 'Voltar') }}</button>
        </form>
        <form v-else-if="stage === 'change'" class="stack" novalidate @submit.prevent="submit">
          <label class="field">{{ t('登录密码', 'Senha de acesso') }}
            <input v-model="login" type="password" autocomplete="current-password" maxlength="72" :disabled="busy">
          </label>
          <label class="field">{{ t('当前支付密码', 'Senha de pagamento atual') }}
            <input :value="current" type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="current = onlyDigits($event)">
          </label>
          <label class="field">{{ t('新支付密码（6 位数字）', 'Nova senha de pagamento (6 dígitos)') }}
            <input :value="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="pin = onlyDigits($event)">
          </label>
          <label class="field">{{ t('确认新支付密码', 'Confirme a nova senha de pagamento') }}
            <input :value="confirmation" type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="confirmation = onlyDigits($event)">
          </label>
          <p v-if="confirmation.length === 6 && pin !== confirmation" class="payment-error">{{ t('两次输入的支付密码不同。', 'As senhas informadas são diferentes.') }}</p>
          <button class="primary" :disabled="busy || !complete">{{ submitLabel }}</button>
        </form>
      </section>
    </dialog>
  </Teleport>
</template>

<style scoped>
.payment-sheet { position: fixed; inset: 0; margin: auto; width: min(calc(100% - 32px), 430px); max-width: 100%; max-height: 85dvh; padding: 0; color: var(--text); background: var(--surface); border: 1px solid var(--line-strong); border-radius: 22px; }
.payment-sheet::backdrop { background: var(--scrim); }
.payment-panel { padding: 16px 18px 20px; }
.payment-panel header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.payment-panel h2 { margin: 0; font-size: 19px; }
.payment-panel p { margin: 0; }
.close { min-width: 44px; min-height: 44px; font-size: 25px; }
.payment-error { color: var(--danger); }
.pin-entry { position: relative; }
.pin-boxes { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
.pin-boxes span { display: grid; place-items: center; height: 48px; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--surface-highlight); font-size: 24px; }
.pin-boxes span.filled, .pin-entry:focus-within .pin-boxes span.next { border-color: var(--accent); }
.pin-entry input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .01; cursor: text; font-size: 16px; }
@media (prefers-reduced-motion: no-preference) {
  .payment-sheet[open] { animation: payment-in 180ms ease-out; }
  @keyframes payment-in { from { opacity: 0; transform: scale(.97); } }
}
</style>
