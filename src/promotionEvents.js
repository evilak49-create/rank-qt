import { api } from './api'

const initialized = new Set()
const sent = new Set()
let loadingSdk
let sendingMemberEvents = false

function loadMetaPixel() {
  if (typeof window.fbq?.callMethod === 'function') return Promise.resolve()
  if (loadingSdk) return loadingSdk

  if (typeof window.fbq !== 'function') {
    const pixel = function () {
      if (pixel.callMethod) pixel.callMethod.apply(pixel, arguments)
      else pixel.queue.push(arguments)
    }
    pixel.push = pixel
    pixel.loaded = true
    pixel.version = '2.0'
    pixel.queue = []
    window.fbq = window._fbq = pixel
  }

  loadingSdk = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.async = true
    script.src = 'https://connect.facebook.net/en_US/fbevents.js'
    const finish = (error) => {
      clearTimeout(timer)
      if (error) {
        script.remove()
        reject(error)
      } else resolve()
    }
    const timer = setTimeout(() => finish(new Error('Pixel unavailable')), 8000)
    script.onload = () => typeof window.fbq?.callMethod === 'function'
      ? finish()
      : finish(new Error('Pixel unavailable'))
    script.onerror = () => finish(new Error('Pixel unavailable'))
    document.head.append(script)
  }).finally(() => { loadingSdk = undefined })

  return loadingSdk
}

async function sendMeta(event, signal) {
  const key = 'qvip:ad:' + event.event_id
  if (sent.has(key)) return true
  try { if (sessionStorage.getItem(key)) return true } catch {}

  await loadMetaPixel()
  if (signal?.aborted) return false
  if (sent.has(key)) return true
  if (!initialized.has(event.pixel_id)) {
    window.fbq('set', 'autoConfig', false, event.pixel_id)
    window.fbq('init', event.pixel_id)
    initialized.add(event.pixel_id)
  }
  window.fbq('trackSingle', event.pixel_id, event.event_name, event.parameters, { eventID: event.event_id })
  sent.add(key)
  try { sessionStorage.setItem(key, '1') } catch {}
  return true
}

export async function trackPromotionLanding() {
  try {
    const { data } = await api('/promotion-events/view', { body: {}, background: true })
    if (data) await sendMeta(data)
  } catch {}
}

export async function trackMemberConversions(signal) {
  if (sendingMemberEvents || document.visibilityState !== 'visible') return
  sendingMemberEvents = true
  try {
    const { data } = await api('/promotion-events', { signal, background: true })
    const ids = []
    for (const event of data) {
      if (signal.aborted) break
      if (await sendMeta(event, signal)) ids.push(event.event_id)
    }
    if (ids.length && !signal.aborted) await api('/promotion-events/ack', { body: { ids }, signal, background: true })
  } catch {
    // Attribution failures must not interrupt member actions.
  } finally {
    sendingMemberEvents = false
  }
}

