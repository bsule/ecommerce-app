import { useMutation, useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'
import { WorkspaceSection } from '@/components/MarketplacePage'

const connectStatus = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data: slug }) => {
    const result = await (
      await sessionClient()
    ).GET('/api/provider/{slug}/stripe-connect/', {
      params: { path: { slug } },
    })
    if (result.response.status === 404) return null
    if (!result.data) throw new Error('Stripe account status is unavailable.')
    return result.data
  })

const connectLink = createServerFn({ method: 'POST' })
  .validator(z.string().min(1))
  .handler(async ({ data: slug }) => {
    const result = await (
      await sessionClient()
    ).POST('/api/provider/{slug}/stripe-connect/', {
      params: { path: { slug } },
    })
    if (!result.data) throw new Error('Stripe test onboarding is unavailable.')
    return result.data.url
  })

export function ProviderProcessorAccount({ slug }: { slug: string }) {
  const status = useQuery({
    queryKey: ['stripe-connect', slug],
    queryFn: () => connectStatus({ data: slug }),
  })
  const connect = useMutation({
    mutationFn: connectLink,
    onSuccess: (url) => window.location.assign(url),
  })
  if (status.isError)
    return <p role="alert">Stripe account status is unavailable.</p>
  if (!status.data?.configured) return null
  return (
    <WorkspaceSection id="payouts" title="Stripe test account">
      <p className="market-ws-text">
        {status.data.transfers_ready
          ? 'Ready to receive test transfers.'
          : status.data.connected
            ? 'Stripe onboarding is still pending.'
            : 'Connect a Stripe test account to receive test transfers.'}
      </p>
      {!status.data.transfers_ready && (
        <button
          className="market-button"
          disabled={connect.isPending}
          onClick={() => connect.mutate({ data: slug })}
        >
          Open Stripe test onboarding
        </button>
      )}
      {connect.isError && (
        <p role="alert" className="market-banner">
          Couldn’t open Stripe test onboarding. Try again.
        </p>
      )}
    </WorkspaceSection>
  )
}
