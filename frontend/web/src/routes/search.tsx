import { CatalogFilters } from '@/components/CatalogFilters'
import { Suspense, useEffect, useRef } from 'react'
import { AddToCart } from '@/components/AddToCart'
import { Price } from '@/components/ProductCard'
import { productQuery } from '@/lib/catalog'
import { useSuspenseQuery } from '@tanstack/react-query'
import { ClientOnly, createFileRoute, Link } from '@tanstack/react-router'
import { CompareTray, SaveControls } from '@/components/SavedProducts'
import { ProductCard } from '@/components/ProductCard'
import { catalogParams, catalogSearch, itemsQuery } from '@/lib/catalog'

export const Route = createFileRoute('/search')({
  validateSearch: catalogSearch,
  loaderDeps: ({ search }) => catalogParams(search),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(itemsQuery(deps)),
  head: () => ({
    meta: [
      { title: 'Search products | Ecom' },
      { name: 'robots', content: 'noindex,follow' },
    ],
  }),
  component: Catalog,
})

function Catalog() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { quickView } = search
  const filters = catalogParams(search)
  const { data } = useSuspenseQuery(itemsQuery(filters))
  return (
    <main className="content collection">
      <h1>
        {search.on_sale ? 'Deals' : search.new ? 'New arrivals' : 'Shop all'}
      </h1>
      <CatalogFilters
        search={filters}
        apply={(next) => {
          void navigate({ search: next })
        }}
      />
      <p className="catalog-count muted">
        {data.count} {data.count === 1 ? 'product' : 'products'}
      </p>
      <div className="products">
        {data.results.map((item) => (
          <div key={item.id}>
            <ProductCard item={item} />
            <SaveControls item={item} />
            {item.slug && (
              <ClientOnly>
                <Link
                  className="quick-link"
                  data-quick-view={item.slug}
                  to="/search"
                  search={{ ...filters, quickView: item.slug }}
                  mask={{
                    to: '/products/$slug',
                    params: { slug: item.slug },
                    unmaskOnReload: true,
                  }}
                  resetScroll={false}
                >
                  Quick view
                </Link>
              </ClientOnly>
            )}
          </div>
        ))}
      </div>
      {data.count === 0 && (
        <p>
          No products match these filters.{' '}
          <Link to="/search" search={{}}>
            Clear filters
          </Link>
        </p>
      )}
      {data.total_pages > 1 && (
        <nav aria-label="Product pages" className="pages">
          {Array.from({ length: data.total_pages }, (_, i) => i + 1).map(
            (page) => (
              <Link
                key={page}
                to="/search"
                search={{ ...search, page: page === 1 ? undefined : page }}
                aria-current={page === data.page ? 'page' : undefined}
              >
                {page}
              </Link>
            ),
          )}
        </nav>
      )}
      <CompareTray />
      {quickView && (
        <QuickView
          key={quickView}
          slug={quickView}
          close={() => {
            void navigate({
              search: filters,
              resetScroll: false,
              replace: true,
            })
          }}
        />
      )}
    </main>
  )
}

function QuickView({ slug, close }: { slug: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => {
      dialog?.close()
      requestAnimationFrame(() => {
        const opener = Array.from(
          document.querySelectorAll<HTMLElement>('[data-quick-view]'),
        ).find((element) => element.dataset.quickView === slug)
        opener?.focus({ preventScroll: true })
      })
    }
  }, [slug])

  return (
    <dialog
      ref={ref}
      className="quick-dialog"
      aria-labelledby="quick-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className="dialog-inner">
        <button
          type="button"
          className="dialog-close"
          aria-label="Close quick view"
          onClick={close}
        >
          ×
        </button>
        <Suspense fallback={<h2 id="quick-title">Loading product…</h2>}>
          <QuickProduct slug={slug} />
        </Suspense>
      </div>
    </dialog>
  )
}

function QuickProduct({ slug }: { slug: string }) {
  const { data: item } = useSuspenseQuery(productQuery(slug))
  return (
    <div className="detail">
      {item.image && (
        <div className="detail-image">
          <img src={item.image} alt={item.name} />
        </div>
      )}
      <div>
        <h2 id="quick-title">{item.name}</h2>
        <Price price={item.price} original={item.compare_at_price} />
        <p>{item.short_description}</p>
        <AddToCart product={item} />
        <Link to="/products/$slug" params={{ slug }}>
          View full details
        </Link>
      </div>
    </div>
  )
}
