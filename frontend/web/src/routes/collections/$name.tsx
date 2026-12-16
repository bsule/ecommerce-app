import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { z } from 'zod'
import { ProductCard } from '@/components/ProductCard'
import { CompareTray, SaveControls } from '@/components/SavedProducts'
import { catalogSearch, itemsQuery, type CatalogSearch } from '@/lib/catalog'

const collections = {
  deals: { title: 'Deals', filters: { on_sale: true, sort: 'discount' } },
  'new-arrivals': {
    title: 'New arrivals',
    filters: { new: true, sort: 'newest' },
  },
  'best-sellers': { title: 'Best sellers', filters: { sort: 'best_selling' } },
} satisfies Record<string, { title: string; filters: CatalogSearch }>

const names = z.enum(['deals', 'new-arrivals', 'best-sellers'])

export const Route = createFileRoute('/collections/$name')({
  validateSearch: catalogSearch.pick({ page: true }),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps, params }) => {
    const name = names.safeParse(params.name)
    if (!name.success) throw notFound()
    const collection = collections[name.data]
    await context.queryClient.ensureQueryData(
      itemsQuery({ ...collection.filters, ...deps }),
    )
    return collection
  },
  head: ({ loaderData, params, match }) => ({
    links: [
      {
        rel: 'canonical',
        href: `/collections/${encodeURIComponent(params.name)}${match.search.page && match.search.page > 1 ? `?page=${match.search.page}` : ''}`,
      },
    ],
    meta: loaderData
      ? [
          { title: `${loaderData.title} | Ecom` },
          {
            name: 'description',
            content: `Shop ${loaderData.title.toLowerCase()} at Ecom.`,
          },
        ]
      : [],
  }),
  component: Collection,
})

function Collection() {
  const collection = Route.useLoaderData()
  const { name } = Route.useParams()
  const search = Route.useSearch()
  const { data } = useSuspenseQuery(
    itemsQuery({ ...collection.filters, ...search }),
  )
  return (
    <main className="content collection">
      <h1>{collection.title}</h1>
      <p className="catalog-count muted">
        {data.count} {data.count === 1 ? 'product' : 'products'}
      </p>
      {data.count === 0 && <p>No products in this collection yet.</p>}
      <div className="products">
        {data.results.map((item) => (
          <div key={item.id}>
            <ProductCard item={item} />
            <SaveControls item={item} />
          </div>
        ))}
      </div>
      {data.total_pages > 1 && (
        <nav className="pages" aria-label="Product pages">
          {Array.from(
            { length: data.total_pages },
            (_, index) => index + 1,
          ).map((page) => (
            <Link
              key={page}
              to="/collections/$name"
              params={{ name }}
              search={{ page: page === 1 ? undefined : page }}
              aria-current={page === data.page ? 'page' : undefined}
            >
              {page}
            </Link>
          ))}
        </nav>
      )}
      <CompareTray />
    </main>
  )
}
