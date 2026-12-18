import { useMutation, useQuery } from '@tanstack/react-query'
import { providerCoverage, saveCoverage } from '@/lib/appointments'
import { WorkspaceSection } from '@/components/MarketplacePage'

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
    <WorkspaceSection
      id="area"
      title="Service area"
      intro="Customers searching these ZIP codes see your published services. Removing a ZIP code never cancels existing appointments."
    >
      {coverage.isPending && <p role="status">Loading ZIP codes…</p>}
      {coverage.isError && <p role="alert">ZIP codes could not be loaded.</p>}
      {coverage.data && !editable && <ZipChips zips={coverage.data} />}
      {coverage.data && editable && (
        <form
          key={coverage.data.join(',')}
          className="market-form"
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
          <ZipChips zips={coverage.data} />
          <label>
            ZIP codes (comma or line separated)
            <textarea
              name="zip_codes"
              rows={2}
              defaultValue={coverage.data.join(', ')}
              onInput={(event) => event.currentTarget.setCustomValidity('')}
            />
          </label>
          {save.isSuccess && (
            <p role="status" className="market-banner market-banner-ok">
              Service area saved.
            </p>
          )}
          {save.isError && (
            <p role="alert" className="market-banner">
              The service area could not be saved.
            </p>
          )}
          <div className="market-button-row">
            <button className="market-button" disabled={save.isPending}>
              Save service area
            </button>
          </div>
        </form>
      )}
    </WorkspaceSection>
  )
}

function ZipChips({ zips }: { zips: string[] }) {
  if (!zips.length) return <p className="market-hint">No ZIP codes yet.</p>
  return (
    <ul className="market-zips" aria-label="Current ZIP codes">
      {zips.map((zip) => (
        <li key={zip} className="market-chip">
          {zip}
        </li>
      ))}
    </ul>
  )
}
