import {
  createCollection,
  localStorageCollectionOptions,
  useLiveQuery,
} from '@tanstack/react-db'
import { useSyncExternalStore } from 'react'
import type { components } from '@/lib/api/schema.gen'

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

export function toggleSaved(name: 'wishlist' | 'compare', product: Product) {
  const collection = getCollection(name)
  if (!collection) return
  if (collection.has(product.id)) {
    collection.delete(product.id)
  } else if (name === 'wishlist' || collection.size < 4) {
    collection.insert({ id: product.id, product, savedAt: Date.now() })
  }
}

export function recordViewed(product: Product) {
  const collection = getCollection('recent')
  if (!collection) return
  void collection.preload().then(() => {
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
  })
}
