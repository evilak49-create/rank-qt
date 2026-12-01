import { shallowRef } from 'vue'

export const paymentRequest = shallowRef(null)

export function pay(path, body) {
  return openPayment({ path, body })
}

export function managePaymentPassword() {
  return openPayment({}).catch(error => {
    if (error.code !== 'payment_password_cancelled') throw error
  })
}

function openPayment(details) {
  if (paymentRequest.value) return Promise.reject(cancelled())
  return new Promise((resolve, reject) => {
    paymentRequest.value = { ...details, resolve, reject }
  })
}

export function cancelled() {
  return Object.assign(new Error('Payment cancelled'), { code: 'payment_password_cancelled' })
}
