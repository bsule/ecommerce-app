import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { categoriesQuery } from '@/lib/catalog'

export function DepartmentMenu() {
  const { data } = useQuery(categoriesQuery)
  const menu = useRef<HTMLDetailsElement>(null)
  const close = () => {
    if (menu.current) menu.current.open = false
  }
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])
  return (
    <details
      className="department-menu"
      ref={menu}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          close()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        close()
        menu.current?.querySelector('summary')?.focus()
      }}
    >
      <summary>Departments</summary>
      <div className="department-panel">
        {data?.map(
          (department) =>
            department.slug && (
              <div key={department.slug}>
                <Link
                  to="/c/$slug"
                  params={{ slug: department.slug }}
                  onClick={close}
                >
                  <strong>{department.name}</strong>
                </Link>
                {department.children.map(
                  (category) =>
                    category.slug && (
                      <Link
                        key={category.slug}
                        to="/c/$slug"
                        params={{ slug: category.slug }}
                        onClick={close}
                      >
                        {category.name}
                      </Link>
                    ),
                )}
              </div>
            ),
        )}
        {!data?.length && (
          <Link to="/search" search={{}} onClick={close}>
            All products
          </Link>
        )}
      </div>
    </details>
  )
}
