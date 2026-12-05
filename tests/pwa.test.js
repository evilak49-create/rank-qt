import assert from 'node:assert/strict'
import test from 'node:test'

test('browser visits are detected independently of installation, including iPhone standalone mode', async () => {
  const { isStandalone, installationUrl } = await import('../src/pwa.js')
  assert.equal(isStandalone({ matches: false }, { standalone: true }), true)
  assert.equal(isStandalone({ matches: true }, {}), true)
  assert.equal(isStandalone({ matches: false }, {}), false)
  assert.equal(installationUrl('qvip.com', 'www.qvip.com'), 'https://qvip.com/?install-pwa=1')
  assert.equal(installationUrl('qvip.com', 'qvip.com'), null)
  assert.equal(installationUrl('qvip.com@invalid.com', 'qvip.com'), null)
  assert.equal(installationUrl('0x7f000001', 'qvip.com'), null)
  assert.equal(installationUrl('qvip.com', 'www.qvip.com', 'pt-BR'), 'https://qvip.com/?install-pwa=1&pwa-lang=pt-BR')
})

test('withdrawal prompts guide Android non-Chrome browsers to Chrome', async () => {
  const { showPwaWithdrawalNotice } = await import('../src/pwa.js')
  const { notices } = await import('../src/feedback.js')
  const android = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36'
  const chrome = android + ' Chrome/131.0.0.0 Mobile Safari/537.36'
  for (const userAgent of [
    chrome + ' SamsungBrowser/26.0', chrome + ' EdgA/131.0',
    chrome.replace('Android 14)', 'Android 14; wv)'),
    chrome + ' [FBAN/FB4A;FBAV/492.0;]', chrome + ' Instagram 355.0',
    android + ' Firefox/130.0',
  ]) {
    showPwaWithdrawalNotice({ userAgent })
    assert.deepEqual(notices.value.shift()?.action, { type: 'open-chrome' })
  }
  for (const userAgent of [chrome, 'Mozilla/5.0 (iPhone) CriOS/131.0', 'Mozilla/5.0 (Windows NT 10.0) Edg/131.0']) {
    showPwaWithdrawalNotice({ userAgent })
    assert.equal(notices.value.shift()?.action, null)
  }
  showPwaWithdrawalNotice({ userAgent: chrome, userAgentData: { brands: [{ brand: 'Chromium' }] } })
  assert.deepEqual(notices.value.shift()?.action, { type: 'open-chrome' })
})

test('Chrome opens the QVIP installation guide in the current language', async () => {
  const { chromeInstallIntent } = await import('../src/pwa.js')
  for (const locale of ['pt-BR', 'zh-CN']) {
    assert.equal(chromeInstallIntent(locale),
      'intent://qvip.com/?install-pwa=1&pwa-lang=' + locale + '#Intent;scheme=https;package=com.android.chrome;end')
  }
})
