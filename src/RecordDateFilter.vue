<script setup>
import { computed, ref, useId } from 'vue'
import { useLocale } from './locale.js'

const props = defineProps({
  dateFrom: { type: String, default: '' },
  dateTo: { type: String, default: '' },
  inline: Boolean,
  platformName: { type: String, default: null },
  platformOptions: { type: Array, default: () => [] },
})
const emit = defineEmits(['change'])
const { t } = useLocale()
const picker = ref(null)
const headingId = useId()
const platformEnabled = computed(() => props.platformName !== null)
const filterTitle = computed(() => platformEnabled.value ? t('筛选', 'Filtrar') : t('筛选时间', 'Filtrar por data'))
const filterActive = computed(() => Boolean(props.dateFrom || props.dateTo || props.platformName))
const from = ref('')
const to = ref('')
const platform = ref('')
const platformSearch = ref('')
const platformExpanded = ref(false)
const platformTrigger = ref(null)
const platformLabelId = useId()
const platformOptionsId = useId()
const matchingPlatforms = computed(() => {
  const query = platformSearch.value.trim().toLowerCase()
  return props.platformOptions.filter(name => name.toLowerCase().includes(query))
})
const hasFilters = computed(() => Boolean(from.value || to.value || platform.value || filterActive.value))

const brasiliaDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function shiftDate(value, days) {
  if (!value) return ''
  const date = new Date(value + 'T00:00:00Z')
  if (Number.isNaN(date.getTime())) return ''
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().split('T')[0]
}

function openPicker() {
  platform.value = props.platformName ?? ''
  platformSearch.value = ''
  platformExpanded.value = false
  if (filterActive.value) {
    from.value = props.dateFrom
    to.value = shiftDate(props.dateTo, 1)
  } else {
    to.value = brasiliaDate.format(new Date())
    from.value = shiftDate(to.value, -1)
  }
  picker.value.showModal()
}

function applyDates() {
  picker.value.close()
  // The picker ends at midnight, while the API includes the entire date_to day.
  const filters = { date_from: from.value, date_to: shiftDate(to.value, -1) }
  if (platformEnabled.value) filters.platform_name_exact = platform.value
  emit('change', filters)
}

function togglePlatforms() {
  platformSearch.value = ''
  platformExpanded.value = !platformExpanded.value
}

function selectPlatform(name) {
  platform.value = name
  platformExpanded.value = false
  platformTrigger.value?.focus()
}

function closePlatformsOnEscape(event) {
  if (!platformExpanded.value) return
  event.stopPropagation()
  event.preventDefault()
  platformExpanded.value = false
  platformTrigger.value?.focus()
}

function clearDateRange() {
  from.value = ''
  to.value = ''
}

function clearFilters() {
  clearDateRange()
  platform.value = ''
  applyDates()
}
</script>

<template>
  <Teleport :to="inline ? 'body' : '#record-date-filter-actions'" :disabled="inline">
    <button class="record-date-filter__trigger" type="button" aria-haspopup="dialog" :data-active="filterActive" @click="openPicker">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16l-6 7v5l-4 2v-7z" /></svg>
      {{ filterTitle }}
      <span v-if="filterActive" class="record-date-filter__dot" :aria-label="t('已筛选', 'Filtro ativo')"></span>
    </button>
  </Teleport>
  <Teleport to="body">
    <dialog ref="picker" class="record-date-filter__dialog" :aria-labelledby="headingId" @click.self="picker.close()">
      <form class="record-date-filter" @submit.prevent="applyDates">
        <div class="record-date-filter__header">
          <div>
            <h2 :id="headingId">{{ filterTitle }}</h2>
            <small>{{ t('巴西利亚时间', 'Horário de Brasília') }}</small>
          </div>
          <button type="button" class="record-date-filter__close" :aria-label="t('关闭', 'Fechar')" autofocus @click="picker.close()">×</button>
        </div>
        <div v-if="platformEnabled" class="record-date-filter__platform" @keydown.esc="closePlatformsOnEscape">
          <span :id="platformLabelId">{{ t('平台名称', 'Nome da plataforma') }}</span>
          <button ref="platformTrigger" class="record-date-filter__platform-toggle" type="button" :aria-expanded="platformExpanded"
                  :aria-controls="platformOptionsId" :aria-describedby="platformLabelId" @click="togglePlatforms">
            <span>{{ platform || t('全部平台', 'Todas as plataformas') }}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div v-show="platformExpanded" :id="platformOptionsId" class="record-date-filter__platform-panel">
            <input v-model="platformSearch" type="search" autocomplete="off" maxlength="120"
                   :aria-label="t('输入平台名称搜索', 'Buscar pelo nome da plataforma')"
                   :placeholder="t('输入平台名称搜索', 'Buscar pelo nome da plataforma')" @keydown.enter.prevent />
            <div class="record-date-filter__platform-results">
              <button v-if="!platformSearch.trim()" type="button" :aria-pressed="!platform" @click="selectPlatform('')">
                {{ t('全部平台', 'Todas as plataformas') }}
              </button>
              <button v-for="name in matchingPlatforms" :key="name" type="button" :aria-pressed="platform === name"
                      @click="selectPlatform(name)">{{ name }}</button>
              <p v-if="!matchingPlatforms.length" role="status">
                {{ platformOptions.length ? t('未找到匹配的平台', 'Nenhuma plataforma encontrada') : t('暂无有红包记录的平台', 'Nenhuma plataforma com bônus') }}
              </p>
            </div>
          </div>
        </div>
        <div v-if="platformEnabled" class="record-date-filter__time-heading">
          <button class="text-button record-date-filter__any-time" type="button"
                  :disabled="!from && !to" @click="clearDateRange">{{ t('不限时间', 'Qualquer data') }}</button>
        </div>
        <div class="record-date-filter__grid">
          <label>
            <span>{{ t('开始时间（00:00）', 'Início (00:00)') }}</span>
            <input v-model="from" type="date" min="0001-01-01" :max="shiftDate(to, -1) || '9998-12-31'" />
          </label>
          <label>
            <span>{{ t('结束时间（00:00）', 'Fim (00:00)') }}</span>
            <input v-model="to" type="date" :min="shiftDate(from, 1) || '0001-01-02'" max="9999-01-01" />
          </label>
        </div>
        <div class="record-date-filter__actions">
          <button class="quiet" type="button" :disabled="!hasFilters" @click="clearFilters">{{ t('清除', 'Limpar') }}</button>
          <button class="primary" type="submit">{{ t('筛选', 'Filtrar') }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.record-date-filter__trigger {
  display: inline-flex;
  justify-self: end;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 0 4px;
  color: var(--highlight);
  font-size: 12px;
  font-weight: 750;
  white-space: nowrap;
}

.record-date-filter__trigger svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linejoin: round;
}

.record-date-filter__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.record-date-filter__dialog {
  position: fixed;
  inset: auto 0 0;
  width: min(100%, 480px);
  max-width: none;
  max-height: calc(100vh - 12px);
  max-height: calc(100dvh - max(12px, env(safe-area-inset-top)));
  margin: 0 auto;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--line-strong);
  border-bottom: 0;
  border-radius: 24px 24px 0 0;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 -14px 55px var(--shadow);
}

@media (prefers-reduced-motion: no-preference) {
  .record-date-filter__dialog[open] {
    animation: record-date-slide-in 220ms ease-out both;
  }

  @keyframes record-date-slide-in {
    from { transform: translateY(100%); }
    to { transform: translateY(0); }
  }
}

.record-date-filter__dialog::backdrop {
  background: var(--scrim);
}

.record-date-filter {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 14px 16px calc(16px + env(safe-area-inset-bottom));
}

.record-date-filter__header,
.record-date-filter__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.record-date-filter__header {
  justify-content: space-between;
}

.record-date-filter__header h2 {
  margin: 0;
  font-size: 17px;
}

.record-date-filter__close {
  width: 44px;
  height: 44px;
  color: var(--muted);
  font-size: 21px;
}

.record-date-filter__header small,
.record-date-filter__platform,
.record-date-filter__grid label {
  color: var(--muted);
  font-size: 12px;
}

.record-date-filter__time-heading { display: flex; justify-content: flex-end; }
.record-date-filter__any-time { min-height: 32px; color: var(--highlight); font-size: 12px; }

.record-date-filter__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

@media (max-width: 480px) {
  .record-date-filter__grid { grid-template-columns: minmax(0, 1fr); }
}

.record-date-filter__platform,
.record-date-filter__grid label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: 4px;
}

.record-date-filter__platform-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface-raised);
  text-align: start;
  overflow-wrap: anywhere;
}

.record-date-filter__platform-toggle svg { width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; }
.record-date-filter__platform-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
.record-date-filter__platform-panel {
  display: grid;
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: 10px;
}

.record-date-filter__platform-results { max-height: 198px; overflow: auto; overscroll-behavior: contain; }
.record-date-filter__platform-results p { margin: 0; padding: 12px 8px; }
.record-date-filter__platform-results button {
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 8px;
  border-radius: 6px;
  color: var(--text);
  text-align: start;
  overflow-wrap: anywhere;
}
.record-date-filter__platform-results button[aria-pressed="true"],
.record-date-filter__platform-results button:hover { background: var(--surface-highlight); color: var(--highlight); }

.record-date-filter__actions {
  justify-content: flex-end;
}

.record-date-filter__actions button {
  width: auto;
  min-height: 38px;
  padding: 6px 14px;
}
</style>
