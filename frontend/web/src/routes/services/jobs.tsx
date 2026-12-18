import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import {
  BriefcaseBusiness,
  Home,
  LockKeyhole,
  MessageSquareQuote,
  PenLine,
} from 'lucide-react'
import { z } from 'zod'
import { EmptyState, PageHeader } from '@/components/MarketplacePage'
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

const jobsSearch = z.object({
  category: z.string().trim().max(60).optional().catch(undefined),
})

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
  validateSearch: jobsSearch,
  loaderDeps: ({ search }) => ({ category: search.category }),
  loader: ({ deps }) => loadJobs({ data: deps.category }),
  head: () => ({ meta: [{ title: 'Jobs and quotes | Localstead' }] }),
  component: Jobs,
})

function Jobs() {
  const { jobs, matching } = Route.useLoaderData()
  const { category } = Route.useSearch()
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
    <main className="market-main market-page">
      <PageHeader
        eyebrow="Quotes"
        title="Jobs and quotes"
        intro="Describe the work once and get private offers from nearby workshops. Accept the one that suits you and it’s booked."
      />
      {(close.isError || withdraw.isError) && (
        <p role="alert" className="market-banner">
          Couldn’t update the job or offer. Refresh and try again.
        </p>
      )}
      <div className="market-page-grid">
        <section className="market-card market-form-card">
          <h2>Request a quote</h2>
          <form
            className="market-form"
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
            <div className="market-form-row">
              <label>
                Service category
                <input
                  key={category ?? 'empty'}
                  name="category"
                  defaultValue={category}
                  required
                  maxLength={60}
                  placeholder="Bike cleaning"
                />
              </label>
              <label className="market-form-zip">
                ZIP code
                <input
                  name="zip"
                  pattern="[0-9]{5}"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="94110"
                  required
                />
              </label>
            </div>
            <label>
              What do you need done?
              <textarea
                name="scope"
                required
                maxLength={2000}
                rows={5}
                placeholder="For example: road bike, full drivetrain clean and a brake check. Free most weekday evenings."
              />
            </label>
            <label>
              In-home service address (optional)
              <input
                name="address"
                maxLength={240}
                autoComplete="street-address"
                aria-describedby="address-hint"
              />
            </label>
            <p id="address-hint" className="market-hint">
              <LockKeyhole size={14} aria-hidden="true" /> Only shared with the
              workshop whose offer you accept. Leave blank to drop off instead.
            </p>
            {post.data && (
              <p role="alert" className="market-auth-error">
                {post.data}
              </p>
            )}
            {post.isError && (
              <p role="alert" className="market-auth-error">
                Couldn’t post this job. Check the details and try again.
              </p>
            )}
            <button
              className="market-button market-form-submit"
              disabled={post.isPending}
            >
              Post job
            </button>
          </form>
        </section>
        <aside className="market-page-side">
          <div className="market-side-card">
            <h2>How quotes work</h2>
            <ol className="market-steps market-steps-compact">
              <li>
                <PenLine size={18} aria-hidden="true" />
                <div>
                  <strong>Describe the job</strong>
                  <span>Workshops covering your ZIP code see it.</span>
                </div>
              </li>
              <li>
                <MessageSquareQuote size={18} aria-hidden="true" />
                <div>
                  <strong>Compare private offers</strong>
                  <span>Each offer has a price, scope and start time.</span>
                </div>
              </li>
              <li>
                <BriefcaseBusiness size={18} aria-hidden="true" />
                <div>
                  <strong>Accept one</strong>
                  <span>It becomes a confirmed appointment right away.</span>
                </div>
              </li>
            </ol>
          </div>
        </aside>
      </div>

      <section className="market-section" aria-labelledby="my-jobs">
        <h2 id="my-jobs" className="market-heading">
          My job posts <span className="market-count">{jobs.length}</span>
        </h2>
        {(accept.data || accept.isError) && (
          <p role="alert" className="market-banner">
            {accept.data ??
              'This offer may have changed. Review the latest offers and try again.'}
          </p>
        )}
        {!jobs.length && (
          <EmptyState Icon={BriefcaseBusiness} title="No job posts yet">
            Post a job above and offers from nearby workshops will appear here.
          </EmptyState>
        )}
        <div className="market-appointments">
          {jobs.map((job) => (
            <article
              className="market-card market-job"
              data-status={job.status}
              key={job.id}
            >
              <div className="market-job-head">
                <div>
                  <h3>
                    {job.category} · {job.zip_code}
                  </h3>
                  <p className="market-provider">
                    <span className="market-status">
                      {jobStatus[job.status]}
                    </span>
                    {job.status === 'open' &&
                      ` · offers accepted until ${appointmentTime(job.expires_at, 'America/Los_Angeles')}`}
                  </p>
                </div>
                {job.status === 'open' && (
                  <button
                    className="market-button-quiet"
                    disabled={close.isPending}
                    onClick={() => close.mutate({ data: job.id })}
                  >
                    Close job
                  </button>
                )}
              </div>
              <p className="market-job-scope">{job.scope}</p>
              {job.in_home && (
                <p className="market-chip">
                  <Home size={14} aria-hidden="true" /> In-home service
                </p>
              )}
              {job.booking ? (
                <Link
                  to="/services/appointments"
                  className="market-button market-job-booked"
                >
                  View confirmed appointment
                </Link>
              ) : job.offers.length ? (
                <div className="market-offers">
                  {job.offers.map((quote) => (
                    <div
                      className="market-offer"
                      data-status={quote.status}
                      key={quote.id}
                    >
                      <div className="market-offer-head">
                        <strong>{quote.provider_name}</strong>
                        <span className="market-offer-price">
                          {servicePrice.format(quote.price_cents / 100)}
                        </span>
                      </div>
                      <p className="market-card-detail">
                        {offerStatus[quote.status]} · version {quote.revision}
                        {quote.status === 'open' &&
                          ` · valid until ${appointmentTime(quote.expires_at, quote.timezone)}`}
                      </p>
                      <p>{quote.scope}</p>
                      <p className="market-offer-time">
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
                  ))}
                </div>
              ) : (
                <p className="market-waiting">
                  <span aria-hidden="true" /> Waiting for offers.
                </p>
              )}
            </article>
          ))}
        </div>
      </section>

      {matching.length > 0 && (
        <section className="market-section" aria-labelledby="quote-jobs">
          <h2 id="quote-jobs" className="market-heading">
            Jobs you can quote{' '}
            <span className="market-count">{matching.length}</span>
          </h2>
          {(offer.data || offer.isError) && (
            <p role="alert" className="market-banner">
              {offer.data ??
                'Couldn’t save the offer. Check the listing, price, and time.'}
            </p>
          )}
          {offer.isSuccess && !offer.data && (
            <p role="status" className="market-banner market-banner-ok">
              Offer saved.
            </p>
          )}
          <div className="market-appointments">
            {matching.map((job) => (
              <article className="market-card market-job" key={job.id}>
                <div className="market-job-head">
                  <h3>
                    {job.category} · {job.zip_code}
                  </h3>
                </div>
                <p className="market-job-scope">{job.scope}</p>
                {job.in_home && (
                  <p className="market-chip">
                    <Home size={14} aria-hidden="true" /> In-home service ·
                    Address shared after acceptance
                  </p>
                )}
                {job.offers
                  .filter((item) => !item.withdrawn)
                  .map((item) => (
                    <div key={item.id} className="market-offer-sent">
                      <span>
                        {servicePrice.format(item.price_cents / 100)} · Offer
                        sent (version {item.revision}) ·{' '}
                        {offerStatus[item.status]}
                      </span>
                      <button
                        type="button"
                        className="market-button-quiet"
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
                  className="market-form market-offer-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const data = new FormData(event.currentTarget)
                    offer.mutate({
                      data: {
                        id: job.id,
                        listing: Number(data.get('listing')),
                        scope: String(data.get('scope')),
                        price_cents: Math.round(
                          Number(data.get('price')) * 100,
                        ),
                        start: new Date(
                          String(data.get('start')),
                        ).toISOString(),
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
                    <textarea name="scope" required maxLength={2000} rows={3} />
                  </label>
                  <div className="market-form-row">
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
                  </div>
                  <button
                    className="market-button market-form-submit"
                    disabled={offer.isPending}
                  >
                    Send offer
                  </button>
                </form>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}
