<script setup>
import { computed, ref, watch } from 'vue'
import { api } from './api'
import { useLocale } from './locale'
import { cancelled, paymentRequest } from './paymentPassword'

const props = defineProps({ scope: String })
const { t } = useLocale()
const dialog = ref(null)
const stage = ref('loading')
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
  required: t('请先设置支付密码', 'Crie sua senha de pagamento primeiro'),
  verify: t('验证支付密码', 'Confirme sua senha de pagamento'),
})[stage.value] || t('支付密码', 'Senha de pagamento'))
const complete = computed(() => pin.value.length === 6 && (stage.value === 'verify' ||
  (!!login.value && pin.value === confirmation.value && (stage.value !== 'change' || current.value.length === 6))))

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
    if (!signal.aborted) stage.value = data.is_set ? (paymentRequest.value.path ? 'verify' : 'change')
      : (paymentRequest.value.path ? 'required' : 'setup')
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

async function submit() {
  if (busy.value || !complete.value) return
  const pending = paymentRequest.value
  const verification = stage.value === 'verify'
  const signal = controller.signal
  busy.value = true
  error.value = ''
  try {
    if (verification) {
      spending = true
      const result = await api(pending.path, { body: { ...pending.body, payment_password: pin.value }, signal, background: true })
      if (!signal.aborted) finish(result)
    } else {
      await api('/payment-password', { method: 'PUT', signal, background: true, body: {
        password: login.value, payment_password: pin.value, payment_password_confirmation: confirmation.value,
        ...(stage.value === 'change' ? { current_payment_password: current.value } : {}),
      } })
      if (signal.aborted) return
      clearFields()
      if (pending.path) stage.value = 'verify'
      else finish(true)
    }
  } catch (failure) {
    if (signal.aborted) return
    pin.value = confirmation.value = ''
    if (verification && failure.code === 'payment_password_not_set') {
      stage.value = 'required'
    } else if (verification && failure.code === 'payment_password_invalid') {
      error.value = t('支付密码错误，请重试。', 'Senha de pagamento incorreta. Tente novamente.')
    } else if (failure.status === 429 && (!verification || failure.code === 'payment_password_locked')) {
      error.value = t('尝试次数过多，请稍后再试。', 'Muitas tentativas. Tente novamente mais tarde.')
    } else if (!verification && failure.errors?.password) {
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
    }
  }
}

const onlyDigits = event => {
  const cleaned = event.target.value.replace(/[^0-9]/g, '').slice(0, 6)
  event.target.value = cleaned
  return cleaned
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
        <template v-if="stage === 'required'">
          <p>{{ t('完成设置后即可继续当前操作。', 'Crie sua senha para continuar com esta operação.') }}</p>
          <button type="button" class="primary" @click="stage = 'setup'">{{ t('立即设置', 'Criar senha') }}</button>
        </template>
        <form v-else-if="['verify', 'setup', 'change'].includes(stage)" class="stack" novalidate @submit.prevent="submit">
          <label v-if="stage !== 'verify'" class="field">{{ t('登录密码', 'Senha de acesso') }}
            <input v-model="login" type="password" autocomplete="current-password" maxlength="72" :disabled="busy">
          </label>
          <label v-if="stage === 'change'" class="field">{{ t('当前支付密码', 'Senha de pagamento atual') }}
            <input :value="current" type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="current = onlyDigits($event)">
          </label>
          <label class="field">{{ stage === 'verify' ? t('支付密码（6 位数字）', 'Senha de pagamento (6 dígitos)') : t('新支付密码（6 位数字）', 'Nova senha de pagamento (6 dígitos)') }}
            <input :value="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="pin = onlyDigits($event)">
          </label>
          <label v-if="stage !== 'verify'" class="field">{{ t('确认新支付密码', 'Confirme a nova senha de pagamento') }}
            <input :value="confirmation" type="password" inputmode="numeric" autocomplete="off" maxlength="6" :disabled="busy" @input="confirmation = onlyDigits($event)">
          </label>
          <p v-if="stage !== 'verify' && confirmation.length === 6 && pin !== confirmation" class="payment-error">{{ t('两次输入的支付密码不同。', 'As senhas informadas são diferentes.') }}</p>
          <button class="primary" :disabled="busy || !complete">{{ stage === 'verify' ? t('确认并提交', 'Confirmar e enviar') : t('保存支付密码', 'Salvar senha de pagamento') }}</button>
        </form>
      </section>
    </dialog>
  </Teleport>
</template>

<style scoped>
.payment-sheet { position: fixed; inset: auto 0 0; margin: 0 auto; width: min(100%, 510px); max-width: 100%; max-height: 85dvh; padding: 0; color: var(--text); background: var(--surface); border: 1px solid var(--line-strong); border-radius: 22px 22px 0 0; }
.payment-sheet::backdrop { background: var(--scrim); }
.payment-panel { padding: 16px 18px max(20px, env(safe-area-inset-bottom)); }
.payment-panel header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.payment-panel h2 { margin: 0; font-size: 19px; }
.payment-panel p { margin: 0; }
.close { min-width: 44px; min-height: 44px; font-size: 25px; }
.payment-error { color: var(--danger); }
@media (prefers-reduced-motion: no-preference) {
  .payment-sheet[open] { animation: payment-in 230ms ease-out; }
  @keyframes payment-in { from { transform: translateY(100%); } }
}
</style>
