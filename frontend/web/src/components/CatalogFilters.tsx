import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { catalogSearch, facetsQuery, type CatalogSearch } from '@/lib/catalog'

export function CatalogFilters({
  search,
  fixedCategory,
  apply,
}: {
  search: CatalogSearch
  fixedCategory?: string
  apply: (next: CatalogSearch) => void
}) {
  const facets = useQuery(
    facetsQuery({ ...search, category: fixedCategory ?? search.category }),
  ).data
  return (
    <form
      method="get"
      action={
        fixedCategory ? `/c/${encodeURIComponent(fixedCategory)}` : '/search'
      }
      className="filters"
      key={JSON.stringify(search)}
      onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        apply(
          catalogSearch.parse({
            ...search,
            q: String(form.get('q')).trim() || undefined,
            sort: form.get('sort'),
            brand: form.get('brand') || undefined,
            category: fixedCategory
              ? undefined
              : form.get('category') || undefined,
            min_price: form.get('min_price') || undefined,
            max_price: form.get('max_price') || undefined,
            in_stock: form.has('in_stock') || undefined,
            page: undefined,
          }),
        )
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
      {!fixedCategory && (
        <select
          aria-label="Category"
          name="category"
          defaultValue={search.category ?? ''}
        >
          <option value="">All categories</option>
          {!facets && search.category && (
            <option value={search.category}>{search.category}</option>
          )}
          {facets?.categories.map((category) => (
            <option key={category.slug} value={category.slug ?? ''}>
              {category.name} ({category.count})
            </option>
          ))}
        </select>
      )}
      <select aria-label="Brand" name="brand" defaultValue={search.brand ?? ''}>
        <option value="">All brands</option>
        {!facets && search.brand && (
          <option value={search.brand}>{search.brand}</option>
        )}
        {facets?.brands.map((brand) => (
          <option key={brand.slug} value={brand.slug ?? ''}>
            {brand.name} ({brand.count})
          </option>
        ))}
      </select>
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
  )
}
