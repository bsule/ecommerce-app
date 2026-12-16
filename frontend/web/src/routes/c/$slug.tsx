import { CatalogFilters } from '@/components/CatalogFilters'
import { BreadcrumbData } from '@/components/BreadcrumbData'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ProductCard } from '@/components/ProductCard'
import { SaveControls } from '@/components/SavedProducts'
import { categoryQuery, catalogSearch, itemsQuery } from '@/lib/catalog'

export const Route = createFileRoute('/c/$slug')({
  validateSearch: catalogSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps, params }) => {
    const [category] = await Promise.all([
      context.queryClient.ensureQueryData(categoryQuery(params.slug)),
      context.queryClient.ensureQueryData(
        itemsQuery({ ...deps, category: params.slug }),
      ),
    ])
    return category
  },
  head: ({ loaderData, params, match }) => ({
    links: [
      {
        rel: 'canonical',
        href: `/c/${encodeURIComponent(params.slug)}${match.search.page && match.search.page > 1 ? `?page=${match.search.page}` : ''}`,
      },
    ],
    meta: loaderData
      ? [
          { title: `${loaderData.name} | Ecom` },
          {
            name: 'description',
            content:
              loaderData.description ||
              `Shop ${loaderData.name.toLowerCase()} at Ecom.`,
          },
          { property: 'og:title', content: `${loaderData.name} | Ecom` },
          { name: 'twitter:card', content: 'summary' },
        ]
      : [],
  }),
  component: Category,
})

function Category() {
  const category = Route.useLoaderData()
  const { slug } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data } = useSuspenseQuery(itemsQuery({ ...search, category: slug }))
  return (
    <main className="content collection">
      <BreadcrumbData
        entries={[
          { name: 'Home', path: '/' },
          ...category.breadcrumbs.flatMap((node) =>
            node.slug ? [{ name: node.name, path: `/c/${node.slug}` }] : [],
          ),
        ]}
      />
      <h1>{category.name}</h1>
      {category.description && <p>{category.description}</p>}
      <CatalogFilters
        search={search}
        fixedCategory={slug}
        apply={(next) => {
          void navigate({ search: next })
        }}
      />
      <p className="catalog-count muted">
        {data.count} {data.count === 1 ? 'product' : 'products'}
      </p>
      {data.count === 0 && <p>No products match these filters.</p>}
      <div className="products">
        {data.results.map((item) => (
          <div key={item.id}>
            <ProductCard item={item} />
            <SaveControls item={item} />
          </div>
        ))}
      </div>
      {data.total_pages > 1 && (
        <nav aria-label="Product pages" className="pages">
          {Array.from({ length: data.total_pages }, (_, i) => i + 1).map(
            (page) => (
              <Link
                key={page}
                to="/c/$slug"
                params={{ slug }}
                search={{ ...search, page }}
                aria-current={page === data.page ? 'page' : undefined}
              >
                {page}
              </Link>
            ),
          )}
        </nav>
      )}
    </main>
  )
}
