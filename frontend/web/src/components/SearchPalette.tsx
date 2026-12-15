import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { itemsQuery } from '@/lib/catalog'

export function SearchPalette() {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debounced] = useDebouncedValue(query.trim(), { wait: 200 })
  const results = useQuery({
    ...itemsQuery({ q: debounced }),
    enabled: open && debounced.length >= 2,
  })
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
        onClick={() => {
          dialog.current?.showModal()
          setOpen(true)
          input.current?.focus()
        }}
      >
        <Search size={22} />
      </button>
      <dialog
        ref={dialog}
        className="quick-dialog"
        aria-labelledby="search-dialog-title"
        onClose={() => setOpen(false)}
      >
        <div className="dialog-inner">
          <button
            className="dialog-close"
            type="button"
            aria-label="Close search"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
          <h2 id="search-dialog-title">Search products</h2>
          <div className="stack-form">
            <label>
              Search catalog
              <input
                ref={input}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>
          {results.isFetching && <p role="status">Searching…</p>}
          {debounced.length >= 2 && results.data?.count === 0 && (
            <p>No matching products</p>
          )}
          {debounced.length >= 2 && (
            <ul>
              {results.data?.results.slice(0, 6).map(
                (item) =>
                  item.slug && (
                    <li key={item.id}>
                      <Link
                        to="/products/$slug"
                        params={{ slug: item.slug }}
                        onClick={() => dialog.current?.close()}
                      >
                        {item.name}
                      </Link>
                    </li>
                  ),
              )}
            </ul>
          )}
          <Link
            className="button"
            to="/search"
            search={{ q: query.trim() || undefined }}
            onClick={() => dialog.current?.close()}
          >
            View search results
          </Link>
        </div>
      </dialog>
    </>
  )
}
