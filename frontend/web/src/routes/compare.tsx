import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { AddToCart } from '@/components/AddToCart'
import { Price } from '@/components/ProductCard'
import { itemsQuery, productQuery } from '@/lib/catalog'

export const Route = createFileRoute('/compare')({
  validateSearch: z.object({
    ids: z
      .array(z.number().int().positive())
      .max(4)
      .optional()
      .catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ ids: search.ids ?? [] }),
  loader: async ({ context, deps }) => {
    if (!deps.ids.length) return []
    const { results } = await context.queryClient.ensureQueryData(
      itemsQuery({ ids: deps.ids.join(',') }),
    )
    return Promise.all(
      results.flatMap((item) =>
        item.slug
          ? [context.queryClient.ensureQueryData(productQuery(item.slug))]
          : [],
      ),
    )
  },
  component: Compare,
})

function Compare() {
  const items = Route.useLoaderData()
  const [differences, setDifferences] = useState(false)
  const rows = [
    ...new Set(items.flatMap((item) => item.specs.map((spec) => spec.label))),
  ]
  return (
    <main className="content collection">
      <h1>Compare products</h1>
      {!items.length ? (
        <p>
          Choose products to compare from{' '}
          <Link to="/search" search={{}}>
            the catalog
          </Link>
          .
        </p>
      ) : (
        <>
          <label>
            <input
              type="checkbox"
              checked={differences}
              onChange={(event) => setDifferences(event.target.checked)}
            />{' '}
            Highlight differences
          </label>
          <div className="compare-scroll">
            <table className="compare-table">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  {items.map((item) => (
                    <th scope="col" key={item.id}>
                      {item.image && <img src={item.image} alt="" />}
                      {item.slug ? (
                        <Link to="/products/$slug" params={{ slug: item.slug }}>
                          {item.name}
                        </Link>
                      ) : (
                        item.name
                      )}
                      <Link
                        className="compare-remove"
                        aria-label={`Remove ${item.name}`}
                        to="/compare"
                        search={{
                          ids: items
                            .filter((other) => other.id !== item.id)
                            .map((other) => other.id),
                        }}
                      >
                        ×
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Price</th>
                  {items.map((item) => (
                    <td key={item.id}>
                      <Price
                        price={item.price}
                        original={item.compare_at_price}
                      />
                    </td>
                  ))}
                </tr>
                {rows.map((label) => {
                  const values = items.map(
                    (item) =>
                      item.specs.find((spec) => spec.label === label)?.value ??
                      '—',
                  )
                  return (
                    <tr
                      key={label}
                      className={
                        differences && new Set(values).size === 1
                          ? 'muted'
                          : undefined
                      }
                    >
                      <th scope="row">{label}</th>
                      {items.map((item, index) => (
                        <td key={item.id}>{values[index]}</td>
                      ))}
                    </tr>
                  )
                })}
                <tr>
                  <th scope="row">Availability</th>
                  {items.map((item) => (
                    <td key={item.id}>
                      <AddToCart id={item.id} available={item.in_stock} />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  )
}
