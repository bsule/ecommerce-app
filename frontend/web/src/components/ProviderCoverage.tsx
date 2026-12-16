import { useMutation, useQuery } from '@tanstack/react-query'
import { providerCoverage, saveCoverage } from '@/lib/appointments'

export function ProviderCoverage({
  slug,
  editable,
}: {
  slug: string
  editable: boolean
}) {
  const coverage = useQuery({
    queryKey: ['provider-coverage', slug],
    queryFn: () => providerCoverage({ data: slug }),
  })
  const save = useMutation({
    mutationFn: saveCoverage,
    onSuccess: () => void coverage.refetch(),
  })
  return (
    <section className="market-card">
      <h2>Service area</h2>
      <p>
        Customers searching these ZIP codes see your published services.
        Removing a ZIP code never cancels existing appointments.
      </p>
      {coverage.isPending && <p role="status">Loading ZIP codes…</p>}
      {coverage.isError && <p role="alert">ZIP codes could not be loaded.</p>}
      {coverage.data && !editable && (
        <p>{coverage.data.join(', ') || 'No ZIP codes yet.'}</p>
      )}
      {coverage.data && editable && (
        <form
          key={coverage.data.join(',')}
          className="market-book-panel"
          onSubmit={(event) => {
            event.preventDefault()
            const input = event.currentTarget.elements.namedItem('zip_codes')
            if (!(input instanceof HTMLTextAreaElement)) return
            const zip_codes = input.value
              .split(/[\s,]+/)
              .map((value) => value.trim())
              .filter(Boolean)
            const invalid = zip_codes.find((value) => !/^\d{5}$/.test(value))
            input.setCustomValidity(
              invalid ? `${invalid} is not a five-digit ZIP code.` : '',
            )
            if (!input.reportValidity()) return
            save.mutate({ data: { slug, zip_codes } })
          }}
        >
          <label>
            ZIP codes (comma or line separated)
            <textarea
              name="zip_codes"
              defaultValue={coverage.data.join(', ')}
              onInput={(event) => event.currentTarget.setCustomValidity('')}
            />
          </label>
          <button className="market-button" disabled={save.isPending}>
            Save service area
          </button>
          {save.isSuccess && <p role="status">Service area saved.</p>}
          {save.isError && (
            <p role="alert">The service area could not be saved.</p>
          )}
        </form>
      )}
    </section>
  )
}
