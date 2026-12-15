import { Suspense, useEffect, useRef } from 'react'
import { AddToCart } from '@/components/AddToCart'
import { Price } from '@/components/ProductCard'
import { productQuery } from '@/lib/catalog'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { ClientOnly, createFileRoute, Link } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { CompareTray, SaveControls } from '@/components/SavedProducts'
import { ProductCard } from '@/components/ProductCard'
import {
  catalogParams,
  catalogSearch,
  facetsQuery,
  itemsQuery,
} from '@/lib/catalog'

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
  const facets = useQuery(facetsQuery(filters)).data
  return (
    <main className="content collection">
      <h1>
        {search.on_sale ? 'Deals' : search.new ? 'New arrivals' : 'Shop all'}
      </h1>
      <ClientOnly>
        <form
          className="filters"
          key={JSON.stringify(search)}
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            void navigate({
              search: catalogSearch.parse({
                ...search,
                q: String(form.get('q')).trim() || undefined,
                sort: form.get('sort'),
                brand: form.get('brand') || undefined,
                category: form.get('category') || undefined,
                min_price: form.get('min_price') || undefined,
                max_price: form.get('max_price') || undefined,
                in_stock: form.has('in_stock') || undefined,
                page: undefined,
              }),
            })
          }}
        >
          <input
            aria-label="Search products"
            type="search"
            maxLength={100}
            name="q"
            placeholder="Search products"
            defaultValue={search.q}
          />
          <select
            aria-label="Sort products"
            name="sort"
            defaultValue={search.sort ?? 'relevance'}
          >
            <option value="relevance">Best match</option>
            <option value="featured">Featured</option>
            <option value="price_asc">Price low to high</option>
            <option value="price_desc">Price high to low</option>
            <option value="newest">Newest</option>
            <option value="rating">Top rated</option>
          </select>
          {facets && (
            <>
              <select
                aria-label="Category"
                name="category"
                defaultValue={search.category ?? ''}
              >
                <option value="">All categories</option>
                {facets.categories.map((category) => (
                  <option key={category.slug} value={category.slug ?? ''}>
                    {category.name} ({category.count})
                  </option>
                ))}
              </select>
              <select
                aria-label="Brand"
                name="brand"
                defaultValue={search.brand ?? ''}
              >
                <option value="">All brands</option>
                {facets.brands.map((brand) => (
                  <option key={brand.slug} value={brand.slug ?? ''}>
                    {brand.name} ({brand.count})
                  </option>
                ))}
              </select>
            </>
          )}
          <input
            aria-label="Minimum price"
            type="number"
            step="0.01"
            min="0"
            name="min_price"
            placeholder="Min price"
            defaultValue={search.min_price}
          />
          <input
            aria-label="Maximum price"
            type="number"
            step="0.01"
            min="0"
            name="max_price"
            placeholder="Max price"
            defaultValue={search.max_price}
          />
          <label>
            <input
              type="checkbox"
              name="in_stock"
              defaultChecked={search.in_stock}
            />{' '}
            In stock
          </label>
          <button className="button" type="submit">
            <Search size={16} /> Apply
          </button>
        </form>
      </ClientOnly>
      <p className="muted">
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
    return () => dialog?.close()
  }, [])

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
        <AddToCart id={item.id} available={item.in_stock} />
        <Link to="/products/$slug" params={{ slug }}>
          View full details
        </Link>
      </div>
    </div>
  )
}
