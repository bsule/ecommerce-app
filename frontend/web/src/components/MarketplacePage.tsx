import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** Title block used at the top of every signed-in marketplace page. */
export function PageHeader({
  eyebrow,
  title,
  intro,
  actions,
}: {
  eyebrow: string
  title: string
  intro?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="market-page-head">
      <div>
        <p className="market-eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {intro && <p className="market-page-intro">{intro}</p>}
      </div>
      {actions && <div className="market-page-actions">{actions}</div>}
    </header>
  )
}

export function EmptyState({
  Icon,
  title,
  children,
  actions,
}: {
  Icon: LucideIcon
  title: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="market-empty-state">
      <span className="market-empty-icon" aria-hidden="true">
        <Icon size={24} />
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
      {actions && <div className="market-empty-actions">{actions}</div>}
    </div>
  )
}

/** Card with a heading row, used for each area of the provider workspace. */
export function WorkspaceSection({
  id,
  title,
  intro,
  count,
  actions,
  children,
}: {
  id: string
  title: string
  intro?: ReactNode
  count?: number
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      className="market-ws-section"
      id={id}
      aria-labelledby={`${id}-title`}
    >
      <header className="market-ws-head">
        <div>
          <h2 id={`${id}-title`}>
            {title}
            {count !== undefined && (
              <span className="market-count">{count}</span>
            )}
          </h2>
          {intro && <p>{intro}</p>}
        </div>
        {actions && <div className="market-ws-actions">{actions}</div>}
      </header>
      {children}
    </section>
  )
}
