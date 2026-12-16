import { BreadcrumbData } from '@/components/BreadcrumbData'
import { ProductGallery } from '@/components/ProductGallery'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Suspense, useEffect } from 'react'
import { RecentlyViewed, SaveControls } from '@/components/SavedProducts'
import { queueViewed } from '@/lib/viewed-queue'
import { Reviews } from '@/components/Reviews'
import { reviewsQuery, reviewsSearch } from '@/lib/reviews'
import { ProductPurchase } from '@/components/ProductPurchase'
import { Price, ProductCard } from '@/components/ProductCard'
import { productQuery, relatedQuery } from '@/lib/catalog'

export const Route = createFileRoute('/products/$slug')({
  validateSearch: reviewsSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, params, deps }) => {
    const item = await context.queryClient.ensureQueryData(
      productQuery(params.slug),
    )
    void context.queryClient.prefetchQuery(relatedQuery(params.slug))
    void context.queryClient.prefetchQuery(reviewsQuery(params.slug, deps))
    return item
  },
  head: ({ loaderData, params }) => ({
    links: [
      {
        rel: 'canonical',
        href: `/products/${encodeURIComponent(params.slug)}`,
      },
    ],
    meta: loaderData
      ? [
          { title: `${loaderData.name} | Ecom` },
          { property: 'og:type', content: 'product' },
          { name: 'twitter:card', content: 'summary_large_image' },
          { property: 'og:title', content: loaderData.name },
          { property: 'og:description', content: loaderData.short_description },
          ...(loaderData.image
            ? [{ property: 'og:image', content: loaderData.image }]
            : []),
          { name: 'description', content: loaderData.short_description },
        ]
      : [],
  }),
  component: Product,
})

function Product() {
  const { slug } = Route.useParams()
  const reviewSearch = Route.useSearch()
  const { data: item } = useSuspenseQuery(productQuery(slug))
  useEffect(() => queueViewed(item), [item])
  return (
    <main className="content collection">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: item.name,
            sku: slug,
            aggregateRating:
              item.review_count > 0
                ? {
                    '@type': 'AggregateRating',
                    ratingValue: item.rating_avg,
                    reviewCount: item.review_count,
                  }
                : undefined,
            image: item.image ?? undefined,
            description: item.short_description,
            brand: item.brand
              ? { '@type': 'Brand', name: item.brand.name }
              : undefined,
            offers: {
              '@type': 'Offer',
              price: item.price,
              priceCurrency: 'USD',
              availability: item.in_stock
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            },
          }).replaceAll('<', '\\u003c'),
        }}
      />
      <BreadcrumbData
        entries={[
          { name: 'Home', path: '/' },
          ...item.breadcrumbs.flatMap((category) =>
            category.slug
              ? [{ name: category.name, path: `/c/${category.slug}` }]
              : [],
          ),
          { name: item.name, path: `/products/${slug}` },
        ]}
      />
      <nav aria-label="Breadcrumb">
        <Link to="/">Home</Link> /{' '}
        <Link
          to="/search"
          search={{ category: item.category.slug ?? undefined }}
        >
          {item.category.name}
        </Link>
      </nav>
      <section className="detail">
        <ProductGallery key={item.id} item={item} />
        <div>
          <p className="muted">{item.brand?.name}</p>
          <h1>{item.name}</h1>
          <Price price={item.price} original={item.compare_at_price} />
          <p className="availability">
            {item.in_stock ? 'In stock' : 'Out of stock'}
          </p>
          <ProductPurchase item={item} />
          <SaveControls item={item} />
          <p>{item.description}</p>
          <h2>Specifications</h2>
          <dl>
            {item.specs.map((spec) => (
              <div key={spec.label}>
                <dt>{spec.label}</dt>
                <dd>{spec.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <div className="reviews-region">
        <Suspense fallback={<p role="status">Loading reviews…</p>}>
          <Reviews slug={slug} search={reviewSearch} />
        </Suspense>
      </div>
      <Suspense fallback={<p>Loading related products…</p>}>
        <Related slug={slug} />
      </Suspense>
      <RecentlyViewed exclude={item.id} />
    </main>
  )
}

function Related({ slug }: { slug: string }) {
  const { data } = useSuspenseQuery(relatedQuery(slug))
  return (
    <section className="collection">
      <h2>Related products</h2>
      <div className="products">
        {data.map((item) => (
          <ProductCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  )
}
