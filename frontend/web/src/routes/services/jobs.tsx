import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import {
  acceptOffer,
  loadJobs,
  postJob,
  sendOffer,
  closeJob,
  withdrawOffer,
} from '@/lib/service-jobs'
import { servicePrice } from '@/lib/services'
import { appointmentTime } from '@/lib/appointments'

const jobStatus = {
  open: 'Open for offers',
  booked: 'Booked',
  closed: 'Closed',
  expired: 'Expired — no offer was accepted',
} as const

const offerStatus = {
  open: 'Open',
  withdrawn: 'Withdrawn by the provider',
  expired: 'Expired',
  accepted: 'Accepted',
  closed: 'Job closed',
} as const

export const Route = createFileRoute('/services/jobs')({
  loader: () => loadJobs(),
  component: Jobs,
})

function Jobs() {
  const { jobs, matching } = Route.useLoaderData()
  const router = useRouter()
  const post = useMutation({
    mutationFn: postJob,
    onSuccess: () => router.invalidate(),
  })
  const accept = useMutation({
    mutationFn: acceptOffer,
    onSettled: () => router.invalidate(),
  })
  const offer = useMutation({
    mutationFn: sendOffer,
    onSuccess: () => router.invalidate(),
  })
  const close = useMutation({
    mutationFn: closeJob,
    onSuccess: () => router.invalidate(),
  })
  const withdraw = useMutation({
    mutationFn: withdrawOffer,
    onSuccess: () => router.invalidate(),
  })
  return (
    <main className="market-main market-detail">
      <h1>Jobs and quotes</h1>
      {(close.isError || withdraw.isError) && (
        <p role="alert">
          Couldn’t update the job or offer. Refresh and try again.
        </p>
      )}
      <section className="market-card">
        <h2>Request a quote</h2>
        <form
          className="market-book-panel"
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const data = new FormData(form)
            post.mutate(
              {
                data: {
                  zip_code: String(data.get('zip')),
                  service_address: String(data.get('address')),
                  category: String(data.get('category')),
                  scope: String(data.get('scope')),
                },
              },
              { onSuccess: (error) => !error && form.reset() },
            )
          }}
        >
          <label>
            Service category
            <input
              name="category"
              required
              maxLength={60}
              placeholder="Bike cleaning"
            />
          </label>
          <label>
            ZIP code
            <input name="zip" pattern="[0-9]{5}" inputMode="numeric" required />
          </label>
          <label>
            What do you need done?{' '}
            <textarea name="scope" required maxLength={2000} />
          </label>
          <label>
            In-home service address (optional)
            <input
              name="address"
              maxLength={240}
              autoComplete="street-address"
            />
          </label>
          <button className="market-button" disabled={post.isPending}>
            Post job
          </button>
          {post.data && <p role="alert">{post.data}</p>}
          {post.isError && (
            <p role="alert">
              Couldn’t post this job. Check the details and try again.
            </p>
          )}
        </form>
      </section>
      <section className="market-appointments">
        <h2>My job posts</h2>
        {!jobs.length && <p>No job posts yet.</p>}
        {(accept.data || accept.isError) && (
          <p role="alert">
            {accept.data ??
              'This offer may have changed. Review the latest offers and try again.'}
          </p>
        )}
        {jobs.map((job) => (
          <article className="market-card" key={job.id}>
            <h3>
              {job.category} · {job.zip_code}
            </h3>
            <p className="market-provider">
              {jobStatus[job.status]}
              {job.status === 'open' &&
                ` · offers accepted until ${appointmentTime(job.expires_at, 'America/Los_Angeles')}`}
            </p>
            <p>{job.scope}</p>
            {job.in_home && <p>In-home service</p>}
            {job.status === 'open' && (
              <button
                className="market-button"
                disabled={close.isPending}
                onClick={() => close.mutate({ data: job.id })}
              >
                Close job
              </button>
            )}
            {job.booking ? (
              <Link to="/services/appointments">
                View confirmed appointment
              </Link>
            ) : job.offers.length ? (
              job.offers.map((quote) => (
                <div className="market-listing-editor" key={quote.id}>
                  <strong>
                    {quote.provider_name} ·{' '}
                    {servicePrice.format(quote.price_cents / 100)}
                  </strong>
                  <p className="market-card-detail">
                    {offerStatus[quote.status]} · version {quote.revision}
                    {quote.status === 'open' &&
                      ` · valid until ${appointmentTime(quote.expires_at, quote.timezone)}`}
                  </p>
                  <p>{quote.scope}</p>
                  <p>
                    {appointmentTime(quote.start, quote.timezone)} ·{' '}
                    {quote.timezone}
                  </p>
                  {quote.status === 'open' && (
                    <button
                      className="market-button"
                      disabled={accept.isPending}
                      onClick={() =>
                        accept.mutate({
                          data: {
                            id: job.id,
                            offer_id: quote.id,
                            revision: quote.revision,
                          },
                        })
                      }
                    >
                      Accept offer
                    </button>
                  )}
                </div>
              ))
            ) : (
              <p>Waiting for offers.</p>
            )}
          </article>
        ))}
      </section>
      {matching.length > 0 && (
        <section className="market-appointments">
          <h2>Jobs you can quote</h2>
          {(offer.data || offer.isError) && (
            <p role="alert">
              {offer.data ??
                'Couldn’t save the offer. Check the listing, price, and time.'}
            </p>
          )}
          {offer.isSuccess && !offer.data && <p role="status">Offer saved.</p>}
          {matching.map((job) => (
            <article className="market-card" key={job.id}>
              <h3>
                {job.category} · {job.zip_code}
              </h3>
              <p>{job.scope}</p>
              {job.in_home && (
                <p>In-home service · Address shared after acceptance</p>
              )}
              {job.offers
                .filter((item) => !item.withdrawn)
                .map((item) => (
                  <div key={item.id} className="market-actions">
                    <span>
                      {servicePrice.format(item.price_cents / 100)} · Offer sent
                      (version {item.revision}) · {offerStatus[item.status]}
                    </span>
                    <button
                      type="button"
                      disabled={withdraw.isPending}
                      onClick={() =>
                        withdraw.mutate({
                          data: {
                            id: job.id,
                            offer_id: item.id,
                            revision: item.revision,
                          },
                        })
                      }
                    >
                      Withdraw offer
                    </button>
                  </div>
                ))}
              <form
                className="market-book-panel"
                onSubmit={(event) => {
                  event.preventDefault()
                  const data = new FormData(event.currentTarget)
                  offer.mutate({
                    data: {
                      id: job.id,
                      listing: Number(data.get('listing')),
                      scope: String(data.get('scope')),
                      price_cents: Math.round(Number(data.get('price')) * 100),
                      start: new Date(String(data.get('start'))).toISOString(),
                      withdrawn: false,
                    },
                  })
                }}
              >
                <label>
                  Your listing
                  <select name="listing" required>
                    {job.listings.map((listing) => (
                      <option
                        key={String(listing.id)}
                        value={String(listing.id)}
                      >
                        {String(listing.title)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  What’s included
                  <textarea name="scope" required maxLength={2000} />
                </label>
                <label>
                  Price (USD)
                  <input
                    name="price"
                    type="number"
                    min="0.01"
                    max="100000"
                    step="0.01"
                    required
                  />
                </label>
                <label>
                  Start in your device time zone
                  <input name="start" type="datetime-local" required />
                </label>
                <button className="market-button" disabled={offer.isPending}>
                  Send offer
                </button>
              </form>
            </article>
          ))}
        </section>
      )}
    </main>
  )
}
