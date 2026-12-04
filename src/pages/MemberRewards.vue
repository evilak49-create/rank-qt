<script setup>
import { pay } from '../paymentPassword'
import EmptyState from '../EmptyState.vue'
import { createRequestId } from '../requestId.js'
import { useLocale } from '../locale.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../api'
import { icons } from '../icons'
import { currentRoute, go, resume, safePath } from '../navigation'
import MemberPagination from './MemberPagination.vue'
import packetClosed from '../assets/red-packet-closed.png'
import packetOpened from '../assets/red-packet-opened.png'
import claimSealed from '../assets/reward-envelope-sealed.png'
import claimOpened from '../assets/reward-envelope-unsealed.png'

const { locale, t } = useLocale()

const props = defineProps({ route: Object, member: Object })
const path = props.route.path
const home = '/red-packets'
const withdraw = home + '/withdraw'
const isHome = path === home
const isInvites = path === home + '/invites'
const isWithdraw = path === withdraw
const isPix = path === '/pix'
const next = safePath(props.route.query.get('next'), '')
const loading = ref(true)
const working = ref(false)
const error = ref('')
const info = ref('')
const packets = ref(null)
const records = ref(null)
const order = ref(null)
const account = ref(null)
const editing = ref(false)
const cpf = ref('')
const recipientName = ref('')
const pixComplete = computed(() => Boolean(account.value?.cpf && account.value?.recipient_name))
const inviteInput = ref(null)
const linkVisible = ref(false)
const reveal = ref(null)
const claimKind = ref('')
const unsealing = ref(false)
const revealedReward = ref(null)
const flyingReward = ref(null)
const freeClaimDialog = ref(null)
const dismissedFreeClaim = ref(null)
const nextClaimButton = ref(null)
const inviteCard = ref(null)
const inviteButton = ref(null)
const inviteDialog = ref(null)
const inviteDialogInput = ref(null)
const inviteDialogLinkVisible = ref(false)
const inviteDialogStatus = ref('')
const claimHeading = ref(null)
const balanceAmount = ref(null)
const animatedBalance = ref(null)
const animatedProgress = ref(null)
const lastInvitation = ref(null)
const claimPlayback = new AbortController()
const rewardMotionMs = 2500
let revealTimer
let claimsTimer
let claimsRefresh
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const statuses = { pending: '待审核', processing: '处理中', paid: '已到账', rejected: '未通过', cancelled: '已取消，款项已退回', failed: '提现失败', unresolved: '结果待确认' }
const withdrawalStatusLabel = order => t(order.rejection_deducted ? '已拒绝，款项已扣除' : statuses[order.status]) || order.status
const round = computed(() => packets.value?.round)
const pageCopy = computed(() => packets.value?.page_copy)
const ready = computed(() => canWithdraw(round.value))
const displayBalance = computed(() => animatedBalance.value ?? round.value?.balance_cents)
const displayProgress = computed(() => animatedProgress.value ?? round.value?.balance_cents)
const claimStack = computed(() => {
  const claims = packets.value?.claims
  if (!claims || !round.value) return null
  const free = claims.daily.reward_cents === null ? 1 : 0
  const invites = claims.pending_invites
  const eligible = round.value.remaining_cents > 0 && round.value.frozen_cents === 0
  const available = eligible ? free + invites : 0
  const behind = Math.max(0, free + invites - (revealedReward.value === null ? 1 : 0))
  return { free, invites, available, behind, kind: free ? 'daily' : 'invite' }
})
const dailyClaimOpened = computed(() => Boolean(claimStack.value && !claimStack.value.free))
const inviteHint = computed(() => t(
  '邀请好友加入并满足活动条件，即可获得额外拆红包机会。',
  'Convide amigos para se cadastrar. Quando cumprirem as condições da campanha, ganhe mais chances de abrir bônus.',
))
const freeClaimDate = computed(() => packets.value?.claims?.daily?.business_date ?? null)
const showFreeClaim = computed(() => isHome && claimStack.value?.free && claimStack.value.available
  && !working.value && dismissedFreeClaim.value !== freeClaimDate.value)

watch(showFreeClaim, visible => {
  const dialog = freeClaimDialog.value
  if (visible && dialog && !dialog.open) dialog.showModal()
  else if (!visible && dialog?.open) dialog.close()
}, { flush: 'post' })

function dismissFreeClaim() {
  dismissedFreeClaim.value = freeClaimDate.value
  freeClaimDialog.value?.close()
}

function openFloatingFreeClaim() {
  dismissFreeClaim()
  claimHeading.value?.scrollIntoView({ block: 'center' })
  openClaim('daily', true)
}
const inviteLink = computed(() => {
  const link = packets.value?.invite_url
  if (typeof link !== 'string' || !link) return ''
  try {
    const url = new URL(link, location.origin)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ''
    return url.origin === location.origin || link.startsWith('https://') ? url.href : ''
  } catch {
    return ''
  }
})
const openKey = 'cash-club:red-packet-open:' + props.member?.id
const attempts = new Map()

function date(value, timeZone) {
  return value ? new Date(value).toLocaleString(locale.value, { timeZone }) : '—'
}

function money(value) {
  return currency.format(Number(value) / 100)
}

function canWithdraw(value) {
  return Boolean(value && !value.closed_at && value.remaining_cents <= 0 && value.frozen_cents === 0 && value.available_cents > 0)
}

function showError(failure) {
  error.value = Object.values(failure.errors ?? {}).flat()[0] || failure.message
}

function getAttempt(key) {
  try {
    const previous = sessionStorage.getItem(key)
    if (previous) return previous
  } catch {}
  if (attempts.has(key)) return attempts.get(key)
  const id = createRequestId()
  attempts.set(key, id)
  try { sessionStorage.setItem(key, id) } catch {}
  return id
}

function clearAttempt(key) {
  attempts.delete(key)
  try { sessionStorage.removeItem(key) } catch {}
}

function pageLink(page) {
  go(path + (page > 1 ? '?page=' + page : ''), { replace: true })
}

function bindPix() {
  if (currentRoute.value.key === props.route.key) {
    go('/pix?' + new URLSearchParams({ next: withdraw }), { replace: true })
  }
}

async function load() {
  error.value = ''
  loading.value = true
  const page = Number(props.route.query.get('page')) || 1
  try {
    if (isHome) {
      packets.value = (await api(home, { fresh: true })).data
      if (round.value) clearAttempt(openKey)
    } else if (isInvites) {
      records.value = await api(home + '/invites?page=' + page)
    } else if (isPix) {
      account.value = (await api('/pix-account')).data
      if ((next === '/cash-wallet/withdraw' || next === withdraw) && !pixComplete.value) editPix()
    } else if (isWithdraw) {
      const [activity, pix] = await Promise.all([api(home), api('/pix-account')])
      packets.value = activity.data
      account.value = pix.data
      if (ready.value && !pixComplete.value) bindPix()
    } else {
      order.value = (await api('/pix-withdrawals/' + props.route.params.id)).data
    }
  } catch (failure) {
    showError(failure)
  } finally {
    loading.value = false
  }
}

async function open() {
  if (working.value || round.value || !packets.value) return
  error.value = ''
  info.value = ''
  working.value = true
  try {
    const { data } = await api(home + '/open', { body: { request_id: getAttempt(openKey) } })
    clearAttempt(openKey)
    if (data.closed_at) {
      await load()
      return
    }
    if (currentRoute.value.key !== props.route.key) return
    function finish() {
      packets.value = { ...packets.value, round: data }
      info.value = t('已拆开红包，初始奖励 ') + money(data.initial_cents) + t('。', '.')
      reveal.value = null
      working.value = false
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish()
    else {
      reveal.value = data
      revealTimer = setTimeout(finish, 1550)
    }
  } catch (failure) {
    showError(failure)
  } finally {
    if (!reveal.value) working.value = false
  }
}

async function refreshClaims() {
  if (!round.value || working.value || document.hidden || claimsRefresh) return
  const request = new AbortController()
  claimsRefresh = request
  try {
    const { data } = await api(home, { signal: request.signal, background: true })
    if (!request.signal.aborted && !working.value && currentRoute.value.key === props.route.key) {
      if (data.round?.id !== round.value?.id) lastInvitation.value = null
      packets.value = data
    }
  } catch {
    // Keep the last loaded view if background refresh fails.
  } finally {
    if (claimsRefresh === request) claimsRefresh = null
  }
}

function claimPause(ms, signal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise(resolve => {
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    signal.addEventListener('abort', finish, { once: true })
  })
}

async function playRewardFlight(reduced, signal) {
  const label = flyingReward.value
  const total = balanceAmount.value
  if (!label || !total || signal.aborted) return
  const amount = total.getBoundingClientRect()
  const bounds = label.getBoundingClientRect()
  const endX = amount.left + (amount.width - bounds.width) / 2 - bounds.left
  const endY = amount.top + (amount.height - bounds.height) / 2 - bounds.top
  const arrive = `translate(${endX}px, ${endY}px)`
  if (reduced) {
    label.style.transform = arrive
    await claimPause(500, signal)
    return
  }

  const flight = label.animate([
    { opacity: 0, transform: 'translateY(62px)', offset: 0 },
    { opacity: 1, transform: 'translateY(35px)', offset: .16 },
    { opacity: 1, transform: arrive, offset: 1 },
  ], { duration: rewardMotionMs, fill: 'both' })
  const cancel = () => flight.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await flight.finished
    await claimPause(500, signal)
    if (!signal.aborted) label.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' })
  } catch (failure) {
    if (!signal.aborted) throw failure
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

function playBalance(target, signal) {
  const progressTarget = Math.min(target, round.value.threshold_cents)
  return new Promise(resolve => {
    let frame
    let start
    function finish() {
      cancelAnimationFrame(frame)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    function advance(now) {
      start ??= now
      const elapsed = now - start
      const count = Math.min(1, elapsed / 1350)
      const progress = Math.min(1, elapsed / rewardMotionMs)
      animatedBalance.value = Math.round(target * (1 - (1 - count) ** 2))
      animatedProgress.value = progressTarget * progress
      if (progress === 1) finish()
      else frame = requestAnimationFrame(advance)
    }
    signal.addEventListener('abort', finish, { once: true })
    frame = requestAnimationFrame(advance)
  })
}

function handleClaim() {
  const stack = claimStack.value
  if (!stack || working.value) return
  if (stack.available) {
    openClaim(stack.kind)
    return
  }
  inviteDialogLinkVisible.value = false
  inviteDialogStatus.value = ''
  inviteDialog.value?.showModal()
}

async function openClaim(kind, fromOverlay = false) {
  if (working.value || !claimStack.value?.available) return
  if (!(kind === 'daily' ? claimStack.value.free : claimStack.value.invites)) return
  const restoreFocus = kind === 'daily' && (fromOverlay || document.activeElement === nextClaimButton.value)
  const { signal } = claimPlayback
  claimsRefresh?.abort()
  error.value = ''
  info.value = ''
  working.value = true
  claimKind.value = kind
  const key = kind === 'daily' ? openKey + ':daily:' + packets.value.claims.daily.business_date : openKey + ':invite'
  let receipt
  try {
    const { data } = await api(home + '/claim/' + kind, { body: { request_id: getAttempt(key) } })
    clearAttempt(key)
    if (signal.aborted || currentRoute.value.key !== props.route.key) return
    if (data.round.closed_at || data.round.id !== round.value?.id) {
      await load()
      return
    }
    receipt = data
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate
    if (!reduced) {
      unsealing.value = true
      await claimPause(510, signal)
    }
    if (signal.aborted) return
    unsealing.value = false
    if (kind === 'invite') lastInvitation.value = data.reward_cents
    packets.value = { ...packets.value, claims: data.claims }
    revealedReward.value = data.reward_cents
    await nextTick()
    await playRewardFlight(reduced, signal)
    if (signal.aborted) return
    if (reduced) revealedReward.value = null
    else animatedBalance.value = animatedProgress.value = 0
    packets.value = { ...packets.value, round: data.round }
    if (!reduced) await playBalance(data.round.balance_cents, signal)
  } catch (failure) {
    if (signal.aborted) return
    if (receipt) {
      // Display the confirmed receipt even if motion playback was interrupted.
      packets.value = { ...packets.value, round: receipt.round, claims: receipt.claims }
      return
    }
    if (failure.status === 409) {
      clearAttempt(key)
      await load()
    }
    showError(failure)
  } finally {
    if (!signal.aborted) {
      claimKind.value = ''
      unsealing.value = false
      revealedReward.value = null
      animatedBalance.value = animatedProgress.value = null
      working.value = false
      if (restoreFocus) {
        await nextTick()
        if (receipt) {
          inviteCard.value?.scrollIntoView({ block: 'nearest' })
        }
        if (document.activeElement === document.body) {
          const next = claimStack.value?.available
            ? nextClaimButton.value
            : dailyClaimOpened.value && inviteLink.value ? inviteButton.value : claimHeading.value
          next?.focus({ preventScroll: true })
        }
      }
    }
  }
}

function revealInviteLink(inDialog) {
  if (inDialog) inviteDialogLinkVisible.value = true
  else linkVisible.value = true
  nextTick(() => (inDialog ? inviteDialogInput : inviteInput).value?.focus())
}

async function copyInvite(inDialog = false) {
  if (!inviteLink.value) return
  const feedback = inDialog ? inviteDialogStatus : info
  feedback.value = ''
  try {
    await navigator.clipboard.writeText(inviteLink.value)
    feedback.value = '邀请链接已复制。'
  } catch {
    feedback.value = '请选中并复制邀请链接。'
    revealInviteLink(inDialog)
  }
}

async function shareInvite(inDialog = false) {
  if (!inviteLink.value) return
  if (navigator.share) {
    try { await navigator.share({ title: t(pageCopy.value?.opening_title || '现金红包邀请'), url: inviteLink.value }); return }
    catch (failure) { if (failure.name === 'AbortError') return }
  }
  revealInviteLink(inDialog)
}

function editPix() {
  cpf.value = account.value?.cpf ?? ''
  recipientName.value = account.value?.recipient_name ?? ''
  info.value = ''
  editing.value = true
}

async function savePix() {
  if (working.value) return
  error.value = ''
  info.value = ''
  working.value = true
  try {
    const name = recipientName.value.trim()
    if (!name || name.length > 120 || !/\p{L}/u.test(name) || /[\u0000-\u001f\u007f]/.test(name)) {
      throw new Error('请输入有效的真实姓名。')
    }
    const value = cpf.value.trim()
    if (!/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(value)) throw new Error('请输入有效的 11 位 CPF。')
    account.value = (await api('/pix-account', { method: 'PUT', body: { cpf: value, recipient_name: name } })).data
    cpf.value = ''
    recipientName.value = ''
    editing.value = false
    if (next && currentRoute.value.key === props.route.key) resume(next)
    else info.value = 'Pix 收款账户已保存。'
  } catch (failure) {
    showError(failure)
  } finally {
    working.value = false
  }
}

function cancelPixEdit() {
  if (next === '/cash-wallet/withdraw' && !pixComplete.value) {
    resume('/member')
    return
  }
  if (next === withdraw) {
    resume(home)
    return
  }
  editing.value = false
  cpf.value = ''
  recipientName.value = ''
  error.value = ''
}

async function confirmWithdrawal() {
  if (working.value || !ready.value || !pixComplete.value) return
  error.value = ''
  working.value = true
  const snapshot = { id: round.value.id, amount: round.value.available_cents, cpf: account.value.cpf, name: account.value.recipient_name }
  try {
    const [activity, pix] = await Promise.all([api(home, { fresh: true }), api('/pix-account', { fresh: true })])
    packets.value = activity.data
    account.value = pix.data
    if (!ready.value) throw new Error('当前红包余额不可提现，请返回查看处理记录。')
    if (!pixComplete.value) {
      bindPix()
      return
    }
    if (round.value.id !== snapshot.id || round.value.available_cents !== snapshot.amount || account.value.cpf !== snapshot.cpf || account.value.recipient_name !== snapshot.name) {
      throw new Error('红包金额或收款账户已更新，请重新核对后确认。')
    }
    if (currentRoute.value.key !== props.route.key) return
    const key = ['cash-club:pix-withdrawal', props.member.id, snapshot.id, snapshot.amount, snapshot.cpf].join(':')
    await pay('/pix-withdrawals', { request_id: getAttempt(key) })
    clearAttempt(key)
    if (currentRoute.value.key === props.route.key) {
      showNotice('提现申请已提交', '可在提现订单中查看处理进度。', 'success')
      resume(home)
    }
  } catch (failure) {
    if (failure.code !== 'payment_password_cancelled') showError(failure)
  } finally {
    working.value = false
  }
}

onMounted(() => {
  load()
  if (!isHome) return
  document.addEventListener('visibilitychange', refreshClaims)
  claimsTimer = setInterval(refreshClaims, 20000)
})
onBeforeUnmount(() => {
  claimPlayback.abort()
  document.removeEventListener('visibilitychange', refreshClaims)
  claimsRefresh?.abort()
  clearInterval(claimsTimer)
  clearTimeout(revealTimer)
})

import { showNotice, watchNotice } from '../feedback'
watchNotice(error, () => isPix ? 'Pix 收款账户提醒' : isWithdraw ? '提现提醒' : '红包活动提醒', 'error')
watchNotice(info, text => text?.startsWith(t('已拆开红包，初始奖励 ')) ? '红包已拆开' : text?.startsWith('Pix') ? '收款账户已保存' : '邀请链接提醒')
</script>

<template>
  <Teleport v-if="isHome" to="body">
    <dialog ref="freeClaimDialog" class="free-claim-dialog"
            :aria-label="t('免费红包', 'Bônus diário gratuito')" aria-describedby="free-claim-invite-hint"
            @cancel.prevent="dismissFreeClaim">
      <div class="free-claim-stage">
        <button class="free-claim-close" type="button" :aria-label="t('关闭', 'Fechar')" @click="dismissFreeClaim">×</button>
        <div class="free-claim-content">
          <button type="button" class="free-claim-action" autofocus @click="openFloatingFreeClaim">
            <img :src="claimSealed" alt="">
            <span>{{ t('拆免费红包', 'Abrir bônus diário') }}</span>
          </button>
          <div class="free-claim-invite">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.shop"/></svg>
            <div>
              <strong>{{ t('邀请好友，多拆红包', 'Convide amigos para abrir mais bônus') }}</strong>
              <p id="free-claim-invite-hint">{{ inviteHint }}</p>
            </div>
          </div>
        </div>
      </div>
    </dialog>
    <dialog ref="inviteDialog" class="reward-invite-dialog" aria-labelledby="reward-invite-dialog-title"
            aria-describedby="reward-invite-dialog-hint" @click.self="inviteDialog.close()">
      <div class="reward-invite">
        <button class="reward-invite-dismiss" type="button" :aria-label="t('关闭', 'Fechar')" @click="inviteDialog.close()">×</button>
        <svg class="reward-invite-symbol" viewBox="0 0 24 24" aria-hidden="true"><path :d="icons.shop"/></svg>
        <h2 id="reward-invite-dialog-title">{{ t('邀请好友，多拆红包', 'Convide amigos para abrir mais bônus') }}</h2>
        <p v-if="claimStack?.invites > 0 && !claimStack.available">{{ t('待拆邀请红包留到下一轮', 'Os bônus de convite não abertos ficam para a próxima rodada') }}</p>
        <p id="reward-invite-dialog-hint">{{ inviteHint }}</p>
        <button type="button" class="reward-cta" autofocus :disabled="!inviteLink" @click="shareInvite(true)">
          {{ t('邀请好友', 'Convidar amigos') }}
        </button>
        <template v-if="inviteDialogLinkVisible">
          <label class="field">{{ t('邀请链接') }}
            <input ref="inviteDialogInput" :value="inviteLink" readonly @focus="$event.target.select()">
          </label>
          <button class="text-button reward-invite-copy" type="button" @click="copyInvite(true)">{{ t('复制链接') }}</button>
        </template>
        <p v-if="inviteDialogStatus" role="status">{{ t(inviteDialogStatus) }}</p>
      </div>
    </dialog>
  </Teleport>
  <div class="member-page" :class="{ 'reward-page': isHome }" :aria-busy="loading">
    <template v-if="isHome">
      <section v-if="packets && !round" class="reward-opening" :data-phase="reveal ? 'reveal' : working ? 'waiting' : 'idle'">
        <h2>{{ t(pageCopy?.opening_title || '现金红包') }}</h2>
        <p v-if="pageCopy?.opening_description" class="reward-opening-description">{{ pageCopy.opening_description }}</p>
        <button class="reward-stage" :disabled="working" @click="open">
          <span class="reward-scene" aria-hidden="true">
            <span class="reward-halo"></span>
            <img class="reward-envelope sealed" :src="packetClosed" alt="">
            <img class="reward-envelope opened" :src="packetOpened" alt="">
            <span v-if="reveal" class="reward-sparks">
              <i v-for="index in 12" :key="index" :style="{ '--ray': index * 30 + 'deg', '--delay': (index % 3) * 40 + 'ms' }"></i>
            </span>
          </span>
          <span v-if="!reveal" class="reward-cta">{{ t(pageCopy?.open_label || '拆开红包') }}</span>
        </button>
        <p v-if="reveal" class="reward-reveal" role="status"><span>{{ t('初始奖励') }}</span><strong>{{ money(reveal.initial_cents) }}</strong></p>
      </section>

      <section v-else-if="round" class="reward-board">
        <div class="reward-balance">
          <div class="reward-total">
            <h2>{{ t(pageCopy?.balance_title || '累计红包') }}</h2>
            <strong ref="balanceAmount">{{ money(displayBalance) }}</strong>
          </div>
          <div class="reward-target">
            <h2 v-if="round.frozen_cents > 0 || round.remaining_cents <= 0">{{ t('提现进度') }}</h2>
            <h2 v-else>{{ t('距离提现还差', 'Falta para sacar') }}</h2>
            <strong v-if="round.frozen_cents > 0" class="reward-target-status">{{ t('提现处理中') }}</strong>
            <strong v-else-if="round.remaining_cents > 0">{{ money(round.remaining_cents) }}</strong>
            <strong v-else class="reward-target-status">{{ t('已达到提现目标') }}</strong>
          </div>
          <div class="reward-balance-progress">
            <progress class="reward-progress" :value="displayProgress" :max="round.threshold_cents" :aria-label="t('提现进度')"></progress>
            <small>{{ t('提现门槛', 'Meta de saque') }} {{ money(round.threshold_cents) }}</small>
          </div>
        </div>
        <section v-if="claimStack" class="reward-claim" :aria-label="t('待拆红包', 'Bônus para abrir')">
          <h3 ref="claimHeading" tabindex="-1">{{ t('待拆红包', 'Bônus para abrir') }}</h3>
          <div class="reward-claim-scene" :data-phase="unsealing ? 'opening' : revealedReward !== null ? 'opened' : 'sealed'">
            <img v-if="claimStack.behind >= 3" :src="claimSealed" class="claim-behind far" alt="">
            <img v-if="claimStack.behind >= 2" :src="claimSealed" class="claim-behind right" alt="">
            <img v-if="claimStack.behind >= 1" :src="claimSealed" class="claim-behind left" alt="">
            <img :src="revealedReward !== null ? claimOpened : claimSealed" class="claim-front" alt="">
          </div>
          <p v-if="revealedReward !== null" ref="flyingReward" class="claim-reward" role="status">+{{ money(revealedReward).replace(/\s+/g, '') }}</p>
          <p class="claim-count">{{ t('可拆次数', 'Aberturas disponíveis') }} <strong>{{ claimStack.available }}</strong></p>
          <button ref="nextClaimButton" type="button" class="claim-button" :disabled="working" @click="handleClaim">
            {{ claimKind ? (revealedReward !== null ? t('红包已拆开', 'Bônus aberto') : t('正在拆开…', 'Abrindo…'))
              : !claimStack.available ? t('拆开红包', 'Abrir bônus')
                : claimStack.kind === 'daily' ? t('拆免费红包', 'Abrir bônus diário') : t('拆邀请红包', 'Abrir bônus de convite') }}
          </button>
          <p class="claim-state">
            <span class="claim-free">{{ t('每日免费', 'Grátis por dia') }} <strong>{{ claimStack.free }}/1</strong></span>
            <span class="claim-invite">{{ t('邀请待拆', 'Convites para abrir') }} <strong>{{ claimStack.invites }}</strong></span>
          </p>
          <p class="claim-state">{{ t('每天免费重置一次', 'A abertura grátis é renovada diariamente') }}</p>
        </section>
        <div class="reward-panel">
          <button v-if="ready" type="button" class="reward-cta" :disabled="working" @click="go(withdraw)">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.cashWallet"/></svg>
            {{ t('申请提现') }}
          </button>
          <section ref="inviteCard" class="reward-invite" :aria-label="t('邀请奖励', 'Recompensa por convite')">
            <p v-if="claimStack" class="reward-invite-status" role="status">
              {{ dailyClaimOpened && claimKind !== 'daily' ? t('今日免费红包已拆开', 'Bônus diário aberto') : '' }}
            </p>
            <strong>{{ t('邀请好友，多拆红包', 'Convide amigos para abrir mais bônus') }}</strong>
            <p>{{ inviteHint }}</p>
            <button ref="inviteButton" type="button" class="reward-cta" :disabled="!inviteLink" @click="shareInvite()">
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m10-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm5 1v6m-3-3h6"/>
              </svg>
              {{ t(pageCopy?.invite_label || '邀请好友') }}
            </button>
          </section>
          <div class="reward-options">
            <button :disabled="!inviteLink" @click="copyInvite()">{{ t('复制链接') }}</button>
            <button @click="go(home + '/invites')">{{ t('邀请明细') }}</button>
          </div>
          <label v-if="linkVisible" class="field">{{ t('邀请链接') }}
            <input ref="inviteInput" :value="inviteLink" readonly @focus="$event.target.select()">
          </label>
        </div>
        <a v-if="round.latest_invite_reward_cents > 0 && lastInvitation === null" class="reward-credit surface" href="#/red-packets/invites"
           @click.prevent="go(home + '/invites')">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.shop"/></svg>
          <span>
            <strong>{{ t('好友奖励已到账', 'Recompensa de convite creditada') }}</strong>
            <small>{{ t('邀请明细') }}</small>
          </span>
          <strong>+{{ money(round.latest_invite_reward_cents) }}</strong>
        </a>
      </section>

      <section v-if="pageCopy?.rules_html" class="surface stack reward-rules">
        <details open>
          <summary>{{ t(pageCopy.rules_title) }}</summary>
          <div class="reward-rule-copy" v-html="t(pageCopy.rules_html)"></div>
        </details>
      </section>
    </template>

    <section v-else-if="isPix" class="stack">
      <form v-if="editing" class="surface stack" @submit.prevent="savePix">
        <label class="field">{{ t('真实姓名', 'Nome completo') }}
          <input v-model.trim="recipientName" type="text" autocomplete="name" maxlength="120" required :disabled="working"
                 :placeholder="t('请输入真实姓名', 'Informe seu nome completo')">
        </label>
        <label class="field">CPF ID
          <input v-model="cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" maxlength="14" required :disabled="working">
        </label>
        <p class="muted">{{ t('请填写 CPF 持有人的真实姓名和已注册为 Pix 收款键的 CPF。', 'Informe o nome do titular e o CPF cadastrado como chave Pix.') }}</p>
        <div class="member-actions centered-actions">
          <button class="primary" :disabled="working">{{ t('保存') }}</button>
          <button class="quiet" type="button" :disabled="working" @click="cancelPixEdit">{{ t('取消') }}</button>
        </div>
      </form>
      <template v-else-if="account">
        <template v-if="pixComplete">
          <dl class="surface summary-list">
            <div><dt>{{ t('真实姓名', 'Nome completo') }}</dt><dd>{{ account.recipient_name }}</dd></div>
            <div><dt>CPF ID</dt><dd>{{ account.cpf }}</dd></div>
          </dl>
          <button class="primary" @click="editPix">{{ t('修改 Pix 收款资料', 'Editar dados Pix') }}</button>
        </template>
        <EmptyState v-else :message="account.cpf ? t('请补填 CPF 持有人的真实姓名。', 'Informe o nome completo do titular do CPF.') : t('尚未绑定 Pix 收款账户。')">
          <button class="primary" @click="editPix">{{ account.cpf ? t('补全 Pix 收款资料', 'Completar dados Pix') : t('绑定 Pix') }}</button>
        </EmptyState>
        <button v-if="next === withdraw" class="quiet" @click="resume(home)">{{ t('返回红包') }}</button>
      </template>
    </section>

    <section v-else-if="isWithdraw" class="surface stack">
      <h2>{{ t('确认提现') }}</h2>
      <template v-if="ready && pixComplete">
        <dl class="member-definition">
          <div><dt>{{ t('提现金额') }}</dt><dd>{{ money(round.available_cents) }}</dd></div>
          <div><dt>{{ t('收款方式') }}</dt><dd>Pix</dd></div>
          <div><dt>{{ t('真实姓名', 'Nome completo') }}</dt><dd>{{ account.recipient_name }}</dd></div>
          <div><dt>CPF ID</dt><dd>{{ account.cpf }}</dd></div>
        </dl>
        <button class="primary" :disabled="working || loading" @click="confirmWithdrawal">{{ t('确认提现') }}</button>
      </template>
      <EmptyState v-else-if="packets && !loading" :message="t('当前没有可提现的红包余额。')" />
      <button class="quiet" :disabled="working" @click="resume(home)">{{ t('返回红包') }}</button>
    </section>

    <section v-else-if="isInvites" class="surface stack">
      <table v-if="records?.data.length" class="member-invite-table">
        <thead>
          <tr>
            <th scope="col">{{ t('手机号码') }}</th>
            <th scope="col">{{ t('注册时间', 'Data de cadastro') }}</th>
            <th scope="col">{{ t('邀请奖励', 'Recompensa') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="invite in records.data" :key="invite.id" class="member-invite-row">
            <td><strong>{{ invite.invitee_phone || '—' }}</strong></td>
            <td><time :datetime="invite.registered_at">{{ date(invite.registered_at, 'America/Sao_Paulo') }}</time></td>
            <td>
              <strong v-if="invite.settled_at && invite.reward_cents != null" class="member-positive">{{ money(invite.reward_cents) }}</strong>
              <strong v-else-if="invite.eligible === false">{{ t('未达有效条件', 'Requisitos pendentes') }}</strong>
              <strong v-else>{{ t('待拆红包', 'Bônus para abrir') }}</strong>
            </td>
          </tr>
        </tbody>
      </table>
      <EmptyState v-else-if="records" :message="t('暂无邀请记录。')" />
      <MemberPagination :page="records" :busy="loading" @page="pageLink" />
    </section>

    <section v-else-if="order" class="surface stack">
      <dl class="member-definition">
        <div><dt>{{ t('订单号') }}</dt><dd>{{ order.order_number }}</dd></div>
        <div><dt>{{ t('申请金额') }}</dt><dd>{{ money(order.amount_cents) }}</dd></div>
        <div v-if="order.recipient_name"><dt>{{ t('真实姓名', 'Nome completo') }}</dt><dd>{{ order.recipient_name }}</dd></div>
        <div><dt>CPF ID</dt><dd>{{ order.cpf }}</dd></div>
        <div><dt>{{ t('申请时间') }}</dt><dd>{{ date(order.created_at) }}</dd></div>
        <div><dt>{{ t('处理状态') }}</dt><dd>{{ withdrawalStatusLabel(order) }}</dd></div>
        <div v-if="order.paid_at"><dt>{{ t('到账时间') }}</dt><dd>{{ date(order.paid_at) }}</dd></div>
        <div v-if="order.review_reason"><dt>{{ t('处理说明') }}</dt><dd>{{ order.review_reason }}</dd></div>
      </dl>
      <div v-if="!order.rejection_deducted && ['failed', 'rejected', 'cancelled'].includes(order.status)" class="member-actions">
        <button class="quiet" @click="go('/pix')">{{ t('核对收款账户') }}</button>
        <button class="quiet" @click="go(home)">{{ t('返回红包') }}</button>
      </div>
    </section>
    <div v-if="error" class="stack">
      <button v-if="!working && !editing && (isHome || !round) && !order" class="quiet" @click="load">{{ t('重新加载') }}</button>
    </div>
  </div>
</template>

<style scoped>
.reward-claim { --claim-scene-height: clamp(96px, 23vh, 148px); position:relative; text-align:center; padding:10px 12px; border:1px solid #2d7074; border-radius:15px; color:#fff2dc; background:radial-gradient(ellipse at 50% 38%,#146570 0%,#0a414a 45%,#052931 83%); }
@media (max-height: 540px) {
  .reward-claim { --claim-scene-height: clamp(82px, 18vh, 105px); }
}
.reward-claim h3 { margin:0; font-size:16px; }
.reward-claim-scene { position:relative; width:min(100%, 238px); height:var(--claim-scene-height); margin:4px auto 2px; }
.reward-claim-scene > img { position:absolute; width:min(118px, 52%); height:100%; inset:0 0 auto; margin-inline:auto; object-fit:contain; filter:drop-shadow(0 5px 7px #08232b9c); }
.free-claim-dialog {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: radial-gradient(ellipse at 50% 42%, #17636d 0%, #0a414a 48%, #062832 100%);
  color: #fff2dc;
  overscroll-behavior: contain;
}
.free-claim-dialog::backdrop { background: #062832; }
.free-claim-stage {
  min-height: 100%;
  display: grid;
  place-items: center;
  padding: calc(58px + env(safe-area-inset-top)) 16px calc(28px + env(safe-area-inset-bottom));
}
.free-claim-content {
  display: grid;
  justify-items: center;
  width: min(100%, 360px);
  gap: clamp(14px, 3vh, 26px);
}
.free-claim-invite {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 12px;
  border: 1px solid #ffdc9880;
  border-radius: 14px;
  background: #062832d9;
  text-align: start;
}
.free-claim-invite svg {
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  fill: none;
  stroke: #ffdc98;
  stroke-width: 1.5;
  stroke-linejoin: round;
}
.free-claim-invite strong, .reward-invite > strong { color: #ffdc98; line-height: 1.3; }
.free-claim-invite p, .reward-invite p {
  margin: 4px 0 0;
  color: #fff2dc;
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.reward-invite {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 14px;
  border: 1px solid #ffdc9866;
  border-radius: 14px;
  background: #402726;
  text-align: center;
}
.reward-invite p { margin: 0; }
.reward-invite .reward-invite-status { color: #f0cab7; font-weight: 650; }
.reward-invite-status:empty { position: absolute; }
.reward-invite .reward-cta { width: 100%; margin-top: 4px; }
.reward-invite-dialog {
  width: min(360px, calc(100% - 32px));
  max-height: calc(100dvh - 28px);
  padding: 0;
  border: 0;
  border-radius: 16px;
  color: #fff2dc;
  background: #402726;
}
.reward-invite-dialog::backdrop { background: var(--scrim); }
.reward-invite-dialog .reward-invite { position: relative; padding: 20px 16px 16px; }
.reward-invite-dialog h2 { margin: 0; color: #ffdc98; font-size: 18px; line-height: 1.3; }
.reward-invite-dismiss { position: absolute; inset: 4px 4px auto auto; width: 44px; height: 44px; font-size: 23px; }
.reward-invite-symbol { width: 25px; height: 25px; margin-bottom: 4px; fill: none; stroke: #ffdc98; stroke-width: 1.5; }
.reward-invite-dialog .field { width: 100%; min-width: 0; margin-top: 4px; text-align: start; }
.reward-invite-copy { min-height: 38px; color: #ffdc98; }
.free-claim-close {
  position: absolute;
  top: calc(8px + env(safe-area-inset-top));
  right: max(12px, env(safe-area-inset-right));
  width: 44px;
  height: 44px;
  border: 1px solid #d4edeb55;
  border-radius: 50%;
  background: #052c346b;
  color: #fff2dc;
  font-size: 25px;
  line-height: 1;
}
.free-claim-action {
  display: grid;
  justify-items: center;
  gap: clamp(10px, 3vh, 24px);
  max-width: 100%;
  padding: 0 8px;
  border-radius: 12px;
  touch-action: manipulation;
}
.free-claim-action img {
  width: clamp(126px, 44vw, 216px);
  max-height: 48vh;
  max-height: 48dvh;
  object-fit: contain;
  filter: drop-shadow(0 0 24px #ffd07085);
}
.free-claim-action span {
  display: grid;
  place-items: center;
  min-height: 44px;
  padding: 7px 17px;
  border-radius: 999px;
  background: #ffdc98;
  color: #711f29;
  font-size: 16px;
  line-height: 1.3;
  font-weight: 800;
  text-align: center;
}
@media (prefers-reduced-motion: no-preference) {
  .free-claim-action img { animation: free-claim-float 3.8s ease-in-out infinite; }
  .free-claim-action:is(:hover, :active) img { animation-play-state: paused; }
}
@keyframes free-claim-float {
  0%, 100% { transform: translateY(2px) rotate(-2deg); }
  50% { transform: translateY(-10px) rotate(2deg); }
}
.claim-front { z-index:1; }
.claim-behind.far { transform:translate(-43px,-9px) rotate(-22deg) scale(.90); }
.claim-behind.left { transform:translate(-25px,-5px) rotate(-12deg) scale(.96); }
.claim-behind.right { transform:translate(36px,-7px) rotate(17deg) scale(.96); }
.reward-claim-scene[data-phase='opening'] .claim-front { animation:member-claim-unseal .5s ease both; }
.reward-claim-scene[data-phase='opened'] .claim-front { animation:member-claim-reveal .27s ease both; }
.claim-count { margin:0 0 2px; }
.claim-state { display:flex; flex-wrap:wrap; justify-content:center; gap:4px 12px; color:#c6e7e3; font-size:12px; margin:0 0 4px; }
.claim-reward { position:absolute; top:calc(var(--claim-scene-height) + 4px); inset-inline:10px; width:max-content; max-width:calc(100% - 20px); margin:0 auto; padding:6px 12px; border-radius:22px; z-index:2; pointer-events:none; font-weight:800; background:#ffdc98; color:#70232c; box-shadow:0 6px 18px #08283188; font-variant-numeric:tabular-nums; }
.claim-button { width:100%; min-height:44px; margin:3px 0 5px; padding:6px 12px; border-radius:10px; color:#711f29; background:#ffdc98; font-weight:800; }
.claim-button:disabled { color:#c6e7e3; background:#123b43; opacity:1; }
@keyframes member-claim-unseal { 28% { transform:translateY(-8px) rotate(-9deg); } 60% { transform:translateY(-10px) rotate(8deg) scale(1.12); } }
@keyframes member-claim-reveal { from { opacity:0; transform:translateY(7px); } to { opacity:1; transform:translateY(0); } }
.reward-opening-description { text-align: center; white-space: pre-line; overflow-wrap: anywhere; }
.reward-rule-copy { display: grid; gap: 0.65rem; margin-top: 0.75rem; overflow-wrap: anywhere; }
.reward-rule-copy :deep(ul) { list-style: disc; padding-inline-start: 1.4rem; }
.reward-rule-copy :deep(ol) { list-style: decimal; padding-inline-start: 1.4rem; }
.reward-rule-copy :deep(blockquote) { border-inline-start: 2px solid var(--line); padding-inline-start: 0.75rem; }
.reward-rule-copy :deep(a) { color: var(--accent); text-decoration: underline; }
</style>
