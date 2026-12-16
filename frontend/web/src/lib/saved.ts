import {
  createCollection,
  localStorageCollectionOptions,
  useLiveQuery,
} from '@tanstack/react-db'
import { useSyncExternalStore } from 'react'
import type { components } from '@/lib/api/schema.gen'
import { takeViewedQueue } from '@/lib/viewed-queue'

type Product = components['schemas']['ItemSummary']
type CollectionName = 'wishlist' | 'compare' | 'recent'
type SavedRow = { id: number; product: Product; savedAt: number }

function createSavedCollection(name: CollectionName) {
  return createCollection(
    localStorageCollectionOptions<SavedRow, number>({
      storageKey: `ecom.db.${name}`,
      getKey: (row) => row.id,
    }),
  )
}

const collections = new Map<
  CollectionName,
  ReturnType<typeof createSavedCollection>
>()
const subscribe = () => () => {}
const hydrated = () => true
const server = () => false

function getCollection(name: CollectionName) {
  if (typeof window === 'undefined') return undefined
  const existing = collections.get(name)
  if (existing) return existing
  const collection = createSavedCollection(name)
  collections.set(name, collection)
  return collection
}

export function useSaved(name: CollectionName) {
  const ready = useSyncExternalStore(subscribe, hydrated, server)
  const collection = ready ? getCollection(name) : undefined
  const { data } = useLiveQuery((query) => {
    if (!collection) return undefined
    return query
      .from({ row: collection })
      .orderBy(({ row }) => row.savedAt, name === 'recent' ? 'desc' : 'asc')
  })
  return data?.map((row) => row.product) ?? []
}

export async function toggleSaved(
  name: 'wishlist' | 'compare',
  product: Product,
) {
  const collection = getCollection(name)
  if (!collection) return
  await collection.preload()
  if (collection.has(product.id)) {
    await collection.delete(product.id).when('settled')
  } else if (name === 'wishlist' || collection.size < 4) {
    await collection
      .insert({ id: product.id, product, savedAt: Date.now() })
      .when('settled')
  }
  window.dispatchEvent(new Event('ecom-saved-change'))
}

export async function recordViewed(product: Product) {
  const collection = getCollection('recent')
  if (!collection) return
  await collection.preload()
  {
    const savedAt = Date.now()
    if (collection.has(product.id)) {
      collection.update(product.id, (row) => {
        row.product = product
        row.savedAt = savedAt
      })
    } else {
      collection.insert({ id: product.id, product, savedAt })
    }
    const expired = [...collection.values()]
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(12)
    if (expired.length) collection.delete(expired.map((row) => row.id))
  }
}

export async function flushViewedQueue() {
  for (const product of takeViewedQueue().reverse()) await recordViewed(product)
}
