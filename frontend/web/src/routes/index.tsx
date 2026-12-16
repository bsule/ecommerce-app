import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import { RecentlyViewed } from '@/components/SavedProducts'
import { ProductCard } from '@/components/ProductCard'
import { itemsQuery } from '@/lib/catalog'

const shelfSize = 5
const featured = itemsQuery({ sort: 'featured', page_size: shelfSize })
const rails = [
  {
    title: 'Shop the deals',
    collection: 'deals',
    query: itemsQuery({
      on_sale: true,
      sort: 'discount',
      page_size: shelfSize,
    }),
  },
  {
    title: 'New arrivals',
    collection: 'new-arrivals',
    query: itemsQuery({ new: true, sort: 'newest', page_size: shelfSize }),
  },
  {
    title: 'Best sellers',
    collection: 'best-sellers',
    query: itemsQuery({ sort: 'best_selling', page_size: shelfSize }),
  },
] as const

const servicesHomeEnabled = createServerFn().handler(
  () => process.env.SERVICES_HOME === 'true',
)

export const Route = createFileRoute('/')({
  validateSearch: z.object({ shop: z.boolean().optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ shop: search.shop }),
  loader: async ({ context, deps }) => {
    if (!deps.shop && (await servicesHomeEnabled()))
      throw redirect({ to: '/services' })
    for (const rail of rails) void context.queryClient.prefetchQuery(rail.query)
    return context.queryClient.ensureQueryData(featured)
  },
  head: () => ({
    links: [{ rel: 'canonical', href: '/' }],
    meta: [
      { title: 'Ecom | Electronics and accessories' },
      {
        name: 'description',
        content: 'Shop phones, computers, audio and accessories at Ecom.',
      },
      { property: 'og:title', content: 'Ecom | Electronics and accessories' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: Home,
})

function Home() {
  const { data } = useSuspenseQuery(featured)
  const hero = data.results[0]
  return (
    <main className="content">
      <div className="bento">
        <section className="hero">
          <div>
            <h1>Tech for every day.</h1>
            <p>Discover phones, laptops, and audio you’ll use every day.</p>
            <Link className="button" to="/search" search={{}}>
              Browse products <ArrowUpRight size={17} />
            </Link>
          </div>
          {hero?.image && hero.slug && (
            <Link
              className="hero-media"
              to="/products/$slug"
              params={{ slug: hero.slug }}
            >
              <img
                src={hero.image}
                alt={hero.name}
                width={640}
                height={480}
                fetchPriority="high"
              />
            </Link>
          )}
        </section>
        <Link
          className="tile tile-deals"
          to="/collections/$name"
          params={{ name: 'deals' }}
        >
          <div>
            <h2>Deals</h2>
            <p>Save on select tech</p>
          </div>
          <ArrowUpRight />
        </Link>
        <Link
          className="tile tile-new"
          to="/collections/$name"
          params={{ name: 'new-arrivals' }}
        >
          <div>
            <h2>New arrivals</h2>
            <p>See what just landed</p>
          </div>
          <ArrowUpRight />
        </Link>
      </div>
      <nav className="category-nav" aria-label="Shop by category">
        <Link to="/c/$slug" params={{ slug: 'computers' }}>
          Computers
        </Link>
        <Link to="/c/$slug" params={{ slug: 'mobile' }}>
          Mobile
        </Link>
        <Link to="/c/$slug" params={{ slug: 'entertainment' }}>
          Entertainment
        </Link>
        <Link to="/c/$slug" params={{ slug: 'accessories' }}>
          Accessories
        </Link>
      </nav>
      <section className="collection">
        <div className="section-heading">
          <h2>Featured picks</h2>
          <Link to="/search" search={{}}>
            Shop all <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="products">
          {data.results.map((item) => (
            <ProductCard key={item.id} item={item} eagerImage />
          ))}
        </div>
      </section>
      {rails.map((rail) => (
        <Suspense
          key={rail.collection}
          fallback={<Skeleton className="my-6 h-40" />}
        >
          <MerchandisingRail rail={rail} />
        </Suspense>
      ))}
      <RecentlyViewed />
    </main>
  )
}

function MerchandisingRail({ rail }: { rail: (typeof rails)[number] }) {
  const { data } = useSuspenseQuery(rail.query)
  if (data.results.length === 0) return null
  return (
    <section className="collection">
      <div className="section-heading">
        <h2>{rail.title}</h2>
        <Link to="/collections/$name" params={{ name: rail.collection }}>
          View collection <ArrowUpRight size={16} />
        </Link>
      </div>
      <div className="products">
        {data.results.map((item) => (
          <ProductCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  )
}
