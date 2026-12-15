import type { components } from '@/lib/api/schema.gen'

type Product = components['schemas']['ItemSummary']
const key = 'ecom.pending-viewed'

export function readViewedQueue(): Product[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

export function queueViewed(product: Product) {
  try {
    const remaining = readViewedQueue().filter((item) => item.id !== product.id)
    localStorage.setItem(
      key,
      JSON.stringify([product, ...remaining].slice(0, 12)),
    )
    window.dispatchEvent(new Event('ecom-saved-change'))
  } catch {
    // Browsing remains available if the browser disables local storage.
  }
}

export function takeViewedQueue() {
  const products = readViewedQueue()
  try {
    localStorage.removeItem(key)
  } catch {
    return []
  }
  return products
}
