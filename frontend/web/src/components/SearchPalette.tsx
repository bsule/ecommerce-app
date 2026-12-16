import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight, Search, X } from 'lucide-react'
import { Price } from '@/components/ProductCard'
import { useEffect, useRef, useState } from 'react'
import { categoriesQuery, itemsQuery } from '@/lib/catalog'

const recentKey = 'ecom.search.recent'

function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(value)
      ? value
          .filter((entry): entry is string => typeof entry === 'string')
          .slice(0, 6)
      : []
  } catch {
    return []
  }
}

export function SearchPalette() {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const resultList = useRef<HTMLUListElement>(null)
  const pressedBackdrop = useRef(false)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState<string[]>([])
  function remember(text: string) {
    const value = text.trim()
    if (!value) return
    const latest = [
      value,
      ...readRecent().filter(
        (term) => term.toLowerCase() !== value.toLowerCase(),
      ),
    ].slice(0, 6)
    setRecent(latest)
    try {
      localStorage.setItem(recentKey, JSON.stringify(latest))
    } catch {
      /* Storage is optional. */
    }
  }
  const [debounced] = useDebouncedValue(query.trim(), { wait: 200 })
  const results = useQuery({
    ...itemsQuery({ q: debounced, sort: 'relevance', page_size: 6 }),
    enabled: open && debounced.length >= 2,
  })
  const categories = useQuery({ ...categoriesQuery, enabled: open })
  const matchingCategories =
    debounced.length >= 2
      ? (categories.data ?? [])
          .flatMap((category) => [category, ...category.children])
          .filter(
            (category) =>
              category.slug &&
              category.name.toLowerCase().includes(debounced.toLowerCase()),
          )
          .slice(0, 5)
      : []
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const target = event.target
      const typing =
        target instanceof HTMLElement &&
        (target.matches('input, textarea, select') || target.isContentEditable)
      if (
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') ||
        (event.key === '/' && !typing)
      ) {
        event.preventDefault()
        if (!dialog.current?.open) {
          dialog.current?.showModal()
          setRecent(readRecent())
          setOpen(true)
          input.current?.focus()
        }
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  return (
    <>
      <button
        type="button"
        aria-label="Search products"
        className="header-search"
        onClick={(event) => {
          event.currentTarget.focus()
          dialog.current?.showModal()
          setRecent(readRecent())
          setOpen(true)
          input.current?.focus()
        }}
      >
        <Search size={18} />
        <span>Search products</span>
        <kbd aria-hidden="true">/</kbd>
      </button>
      <dialog
        ref={dialog}
        className="quick-dialog search-dialog"
        aria-labelledby="search-dialog-title"
        onClose={() => setOpen(false)}
        onPointerDown={(event) => {
          pressedBackdrop.current = event.target === event.currentTarget
        }}
        onClick={(event) => {
          if (pressedBackdrop.current && event.target === event.currentTarget)
            event.currentTarget.close()
          pressedBackdrop.current = false
        }}
      >
        <div className="dialog-inner search-dialog-inner">
          <header className="search-dialog-header">
            <h2 id="search-dialog-title">Search products</h2>
            <button
              className="dialog-close"
              type="button"
              aria-label="Close search"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <form
            className="palette-form"
            onSubmit={(event) => {
              event.preventDefault()
              remember(query)
              dialog.current?.close()
              void navigate({
                to: '/search',
                search: { q: query.trim() || undefined },
              })
            }}
          >
            <div className="palette-field">
              <Search size={19} aria-hidden="true" />
              <input
                ref={input}
                type="search"
                aria-label="Search catalog"
                placeholder="Search by product or brand"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowDown') return
                  const first =
                    resultList.current?.querySelector<HTMLAnchorElement>('a')
                  if (!first) return
                  event.preventDefault()
                  first.focus()
                }}
              />
            </div>
            <button className="button" type="submit">
              Search <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>
          {!query.trim() && (
            <div className="search-links">
              {recent.length > 0 && (
                <>
                  <div className="section-heading">
                    <h3>Recent searches</h3>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          localStorage.removeItem(recentKey)
                        } catch {
                          /* Storage is optional. */
                        }
                        setRecent([])
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  <ul>
                    {recent.map((term) => (
                      <li key={term}>
                        <Link
                          to="/search"
                          search={{ q: term }}
                          onClick={() => {
                            remember(term)
                            dialog.current?.close()
                          }}
                        >
                          {term}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h3>Explore collections</h3>
              <nav aria-label="Popular collections">
                <Link
                  to="/collections/$name"
                  params={{ name: 'deals' }}
                  onClick={() => dialog.current?.close()}
                >
                  Deals
                </Link>
                <Link
                  to="/collections/$name"
                  params={{ name: 'new-arrivals' }}
                  onClick={() => dialog.current?.close()}
                >
                  New arrivals
                </Link>
                <Link
                  to="/collections/$name"
                  params={{ name: 'best-sellers' }}
                  onClick={() => dialog.current?.close()}
                >
                  Best sellers
                </Link>
              </nav>
            </div>
          )}
          {results.isFetching && <p role="status">Searching…</p>}
          {debounced.length >= 2 && results.data?.count === 0 && (
            <p>No matching products</p>
          )}
          {debounced.length >= 2 && (
            <ul
              ref={resultList}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                const links = Array.from(
                  event.currentTarget.querySelectorAll('a'),
                )
                if (!(event.target instanceof HTMLAnchorElement)) return
                const index = links.indexOf(event.target)
                if (index < 0) return
                event.preventDefault()
                if (index === 0 && event.key === 'ArrowUp')
                  input.current?.focus()
                else
                  links[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
              }}
            >
              {results.data?.results.slice(0, 6).map(
                (item) =>
                  item.slug && (
                    <li key={item.id}>
                      <Link
                        className="palette-result"
                        aria-label={item.name}
                        to="/products/$slug"
                        params={{ slug: item.slug }}
                        onClick={() => {
                          remember(query)
                          dialog.current?.close()
                        }}
                      >
                        {item.image && (
                          <img
                            src={item.image}
                            alt=""
                            width={36}
                            height={36}
                            loading="lazy"
                          />
                        )}
                        <span>{highlight(item.name, debounced)}</span>
                        <span className="muted">{item.brand?.name}</span>
                        <Price price={item.price} />
                      </Link>
                    </li>
                  ),
              )}
            </ul>
          )}
          {matchingCategories.length > 0 && (
            <section className="search-links" aria-label="Matching categories">
              <h3>Categories</h3>
              <ul>
                {matchingCategories.map(
                  (category) =>
                    category.slug && (
                      <li key={category.slug}>
                        <Link
                          to="/c/$slug"
                          params={{ slug: category.slug }}
                          onClick={() => {
                            remember(query)
                            dialog.current?.close()
                          }}
                        >
                          {category.name}
                        </Link>
                      </li>
                    ),
                )}
              </ul>
            </section>
          )}
        </div>
      </dialog>
    </>
  )
}

function highlight(text: string, query: string) {
  const start = text.toLowerCase().indexOf(query.toLowerCase())
  return start < 0 || !query ? (
    text
  ) : (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, start + query.length)}</mark>
      {text.slice(start + query.length)}
    </>
  )
}
