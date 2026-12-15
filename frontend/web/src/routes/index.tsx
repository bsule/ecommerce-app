import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import { RecentlyViewed } from '@/components/SavedProducts'
import { ProductCard } from '@/components/ProductCard'
import { itemsQuery } from '@/lib/catalog'

const featured = itemsQuery()

export const Route = createFileRoute('/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(featured),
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
            <h1>Find your next upgrade.</h1>
            <p>Shop phones, computers, audio and more.</p>
            <Link className="button" to="/search" search={{}}>
              Explore the catalog <ArrowUpRight size={17} />
            </Link>
          </div>
          {hero?.image && hero.slug && (
            <Link to="/products/$slug" params={{ slug: hero.slug }}>
              <img src={hero.image} alt={hero.name} fetchPriority="high" />
            </Link>
          )}
        </section>
        <Link
          className="tile tile-deals"
          to="/collections/$name"
          params={{ name: 'deals' }}
        >
          <h2>Deals</h2>
          <ArrowUpRight />
        </Link>
        <Link
          className="tile tile-new"
          to="/collections/$name"
          params={{ name: 'new-arrivals' }}
        >
          <h2>New arrivals</h2>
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
          <h2>Featured products</h2>
          <Link to="/search" search={{}}>
            Shop all <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="products">
          {data.results.slice(0, 8).map((item) => (
            <ProductCard key={item.id} item={item} />
          ))}
        </div>
      </section>
      <RecentlyViewed />
    </main>
  )
}
