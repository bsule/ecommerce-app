import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, useState } from 'react'
import { z } from 'zod'
import type { components } from '@/lib/api/schema.gen'
import {
  setStaffProductVisibility,
  staffProducts,
  updateStaffProduct,
} from '@/lib/staff'

type Product = components['schemas']['StaffProduct']
const helper = createColumnHelper<Product>()
const columns = [
  helper.accessor('name', { header: 'Name' }),
  helper.accessor((row) => Number(row.price), {
    id: 'price',
    header: 'Price',
    cell: ({ row }) => row.original.price,
  }),
  helper.accessor('stock', { header: 'Stock' }),
  helper.accessor('is_active', {
    header: 'Visibility',
    cell: ({ getValue }) => (getValue() ? 'Active' : 'Hidden'),
  }),
]

export const Route = createFileRoute('/admin/products')({
  validateSearch: z.object({
    page: z.number().int().positive().optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => staffProducts({ data: deps.page ?? 1 }),
  component: Products,
})

function Products() {
  const page = Route.useLoaderData()
  const [filter, setFilter] = useState('')
  const [visibility, setVisibility] = useState<Record<string, boolean>>({})
  const [selection, setSelection] = useState<Record<string, boolean>>({})
  const router = useRouter()
  const bulk = useMutation({
    mutationFn: (active: boolean) =>
      setStaffProductVisibility({
        data: {
          ids: Object.keys(selection)
            .filter((id) => selection[id])
            .map(Number),
          is_active: active,
        },
      }),
    onSuccess: async () => {
      setSelection({})
      await router.invalidate()
    },
  })
  const hasSelection = Object.values(selection).some(Boolean)
  const [selected, setSelected] = useState<Product>()
  const list = useRef<HTMLDivElement>(null)
  // TanStack Table v8 manages its row model and sorting independently of React Compiler.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: page.results,
    columns,
    state: {
      globalFilter: filter,
      rowSelection: selection,
      columnVisibility: visibility,
    },
    onColumnVisibilityChange: setVisibility,
    getRowId: (row) => String(row.id),
    onRowSelectionChange: setSelection,
    onGlobalFilterChange: setFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  })
  const rows = table.getRowModel().rows
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => list.current,
    estimateSize: () => 54,
    overscan: 8,
  })
  const visible = virtualizer.getVirtualItems()

  return (
    <section className="collection">
      <h1>Products</h1>
      <label className="stack-form">
        Filter this page
        <input
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </label>
      <div className="category-nav">
        <button
          className="button"
          type="button"
          disabled={!hasSelection || bulk.isPending}
          onClick={() => bulk.mutate(true)}
        >
          Activate selected
        </button>
        <button
          className="button"
          type="button"
          disabled={!hasSelection || bulk.isPending}
          onClick={() => bulk.mutate(false)}
        >
          Deactivate selected
        </button>
      </div>
      {bulk.error && <p role="alert">{bulk.error.message}</p>}
      <fieldset className="category-nav">
        <legend>Columns</legend>
        {table
          .getAllLeafColumns()
          .filter((column) => column.id !== 'name')
          .map((column) => (
            <label key={column.id} className="capitalize">
              <input
                type="checkbox"
                checked={column.getIsVisible()}
                onChange={column.getToggleVisibilityHandler()}
              />{' '}
              {column.id === 'is_active' ? 'Visibility' : column.id}
            </label>
          ))}
      </fieldset>
      <div className="staff-table" ref={list}>
        <table>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                <th scope="col">Select</th>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col">
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      {flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                      {header.column.getIsSorted() === 'asc'
                        ? ' ↑'
                        : header.column.getIsSorted() === 'desc'
                          ? ' ↓'
                          : ''}
                    </button>
                  </th>
                ))}
                <th scope="col">Actions</th>
              </tr>
            ))}
          </thead>
          <tbody>
            {!!visible[0]?.start && (
              <tr aria-hidden="true">
                <td
                  colSpan={table.getVisibleLeafColumns().length + 2}
                  style={{ height: visible[0].start }}
                />
              </tr>
            )}
            {visible.map((item) => {
              const row = rows[item.index]
              return (
                row && (
                  <tr
                    key={row.original.id}
                    data-index={item.index}
                    ref={virtualizer.measureElement}
                  >
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.original.name}`}
                        checked={row.getIsSelected()}
                        onChange={row.getToggleSelectedHandler()}
                      />
                    </td>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </td>
                    ))}
                    <td>
                      <button
                        type="button"
                        className="button"
                        onClick={() => setSelected(row.original)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                )
              )
            })}
            {visible.length > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={table.getVisibleLeafColumns().length + 2}
                  style={{
                    height:
                      virtualizer.getTotalSize() - (visible.at(-1)?.end ?? 0),
                  }}
                />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <nav className="pages" aria-label="Product pages">
        {page.previous && (
          <Link to="/admin/products" search={{ page: page.page - 1 }}>
            Previous
          </Link>
        )}
        <span>
          Page {page.page} of {page.total_pages}
        </span>
        {page.next && (
          <Link to="/admin/products" search={{ page: page.page + 1 }}>
            Next
          </Link>
        )}
      </nav>
      {selected && (
        <EditProduct
          key={selected.id}
          product={selected}
          close={() => setSelected(undefined)}
        />
      )}
    </section>
  )
}

function EditProduct({
  product,
  close,
}: {
  product: Product
  close: () => void
}) {
  const router = useRouter()
  const mutation = useMutation({
    mutationFn: (form: FormData) =>
      updateStaffProduct({
        data: {
          id: product.id,
          price: String(form.get('price')),
          stock: Number(form.get('stock')),
          is_active: form.has('active'),
        },
      }),
    onSuccess: async () => {
      await router.invalidate()
      close()
    },
  })
  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault()
        mutation.mutate(new FormData(event.currentTarget))
      }}
    >
      <h2>Edit {product.name}</h2>
      <label>
        Price
        <input
          name="price"
          type="number"
          min="0"
          step="0.01"
          defaultValue={product.price}
          required
        />
      </label>
      <label>
        Stock
        <input
          name="stock"
          type="number"
          min="0"
          step="1"
          defaultValue={product.stock}
          required
        />
      </label>
      <label>
        <input
          name="active"
          type="checkbox"
          defaultChecked={product.is_active}
        />{' '}
        Active
      </label>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <button className="button" type="submit" disabled={mutation.isPending}>
        Save product
      </button>
      <button type="button" onClick={close}>
        Cancel
      </button>
    </form>
  )
}
