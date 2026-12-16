import type { ReactNode } from 'react'

export function CatalogPagination({
  page,
  total,
  link,
}: {
  page: number
  total: number
  link: (target: number, label: ReactNode) => ReactNode
}) {
  if (total < 2) return null
  const pages = [...new Set([1, page - 1, page, page + 1, total])]
    .filter((target) => target >= 1 && target <= total)
    .sort((a, b) => a - b)
  return (
    <nav className="pages" aria-label="Product pages">
      {page > 1 ? link(page - 1, 'Previous') : <span>Previous</span>}
      {pages.map((target, index) => (
        <span key={target} className="page-number">
          {target - (pages[index - 1] ?? 0) > 1 && (
            <span aria-hidden="true">…</span>
          )}
          {link(target, target)}
        </span>
      ))}
      {page < total ? link(page + 1, 'Next') : <span>Next</span>}
    </nav>
  )
}
