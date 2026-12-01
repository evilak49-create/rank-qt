<script setup>
import { pay } from '../paymentPassword'
import { createRequestId } from '../requestId.js'
import { useLocale } from '../locale.js'
import { computed, onMounted, ref } from 'vue'
import { api } from '../api'
import { showNotice, watchNotice } from '../feedback'
import { formatBrl, parseBrl } from '../money'
import { currentRoute, go } from '../navigation'

const { t } = useLocale()

const props = defineProps({ member: Object })
const emit = defineEmits(['refresh-member'])
const wallet = ref(null)
const amount = ref('')
const error = ref('')
const loading = ref(true)
const pending = ref(false)
const cents = computed(() => parseBrl(amount.value))
const busy = computed(() => loading.value || pending.value)
const attemptKey = 'cash-club:cash-withdrawal:' + props.member.id
const attempt = ref(null)
try {
  const previous = JSON.parse(sessionStorage.getItem(attemptKey) || 'null')
  if (Number.isSafeInteger(previous?.amount) && previous.amount > 0 && typeof previous.id === 'string') {
    attempt.value = previous
    const digits = String(previous.amount).padStart(3, '0')
    amount.value = digits.slice(0, -2) + ',' + digits.slice(-2)
  }
} catch {}
const canSubmit = computed(() => Boolean(attempt.value || (
  wallet.value?.cpf && wallet.value?.recipient_name && cents.value && cents.value <= wallet.value.available_balance_cents
)))

function showError(failure) {
  error.value = Object.values(failure.errors ?? {}).flat()[0] || failure.message
}

async function load() {
  const routeKey = currentRoute.value.key
  loading.value = true
  error.value = ''
  try {
    const { data } = await api('/cash-wallet', { fresh: true })
    if (currentRoute.value.key !== routeKey) return
    if ((!data.cpf || !data.recipient_name) && !attempt.value) {
      go('/pix?' + new URLSearchParams({ next: '/cash-wallet/withdraw' }), { replace: true })
      return
    }
    wallet.value = data
  } catch (failure) {
    if (currentRoute.value.key === routeKey) showError(failure)
  } finally {
    loading.value = false
  }
}

function clearAttempt() {
  attempt.value = null
  try { sessionStorage.removeItem(attemptKey) } catch {}
}

async function submit() {
  if (busy.value || !wallet.value || !canSubmit.value) return
  const requested = attempt.value?.amount ?? cents.value
  const routeKey = currentRoute.value.key
  pending.value = true
  error.value = ''
  const existingAttempt = !!attempt.value
  let submitted = false
  try {
    if (!attempt.value) {
      const { cpf, recipient_name: recipientName } = wallet.value
      wallet.value = (await api('/cash-wallet', { fresh: true })).data
      if (currentRoute.value.key !== routeKey) return
      if (wallet.value.cpf !== cpf || wallet.value.recipient_name !== recipientName) throw new Error('Pix 收款账户已更新，请核对后重新确认。')
      if (requested > wallet.value.available_balance_cents) throw new Error('可用余额已更新，请重新输入提现金额。')
      attempt.value = { amount: requested, id: createRequestId() }
      try { sessionStorage.setItem(attemptKey, JSON.stringify(attempt.value)) } catch {}
    }
    submitted = true
    await pay('/cash-wallet/withdrawals', { request_id: attempt.value.id, amount_cents: requested })
    clearAttempt()
    amount.value = ''
    showNotice('提现申请已提交', '可在提现订单中查看处理进度。', 'success')
    emit('refresh-member')
    await load()
  } catch (failure) {
    if (failure.code === 'payment_password_cancelled') {
      if (!existingAttempt && !failure.submitted) clearAttempt()
      return
    }
    if (submitted && [400, 403, 404, 409, 422].includes(failure.status)) clearAttempt()
    showError(failure)
  } finally {
    pending.value = false
  }
}

onMounted(() => load())
watchNotice(error, '余额提现提醒', 'error')
</script>

<template>
  <div class="stack" :aria-busy="busy">
    <button v-if="error && !pending" type="button" class="quiet" :disabled="loading" @click="load()">{{ t('刷新余额') }}</button>

    <section v-if="wallet" class="surface stack">
      <dl class="summary-list">
        <div><dt>{{ t('可用余额') }}</dt><dd>{{ formatBrl(wallet.available_balance_cents) }}</dd></div>
        <div v-if="wallet.held_balance_cents > 0"><dt>{{ t('提现处理中') }}</dt><dd>{{ formatBrl(wallet.held_balance_cents) }}</dd></div>
        <div v-if="wallet.recipient_name"><dt>{{ t('真实姓名', 'Nome completo') }}</dt><dd>{{ wallet.recipient_name }}</dd></div>
        <div v-if="wallet.cpf"><dt>CPF ID</dt><dd>{{ wallet.cpf }}</dd></div>
      </dl>
      <form class="stack" @submit.prevent="submit">
        <label class="field">{{ t('提现金额（BRL）') }}
          <input v-model="amount" maxlength="18" inputmode="decimal" autocomplete="off" :disabled="busy || !!attempt" required>
        </label>
        <p v-if="!attempt && amount && (!cents || cents > wallet.available_balance_cents)" class="muted">{{ t('请输入不超过可用余额的金额，最多两位小数。') }}</p>
        <button class="primary" :disabled="busy || !canSubmit">{{ t('确认申请提现') }}</button>
      </form>
    </section>
  </div>
</template>
