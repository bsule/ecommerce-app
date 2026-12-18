import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import {
  ArrowRight,
  BadgeCheck,
  ClipboardList,
  Rocket,
  Store,
} from 'lucide-react'
import { providerApplication, providerList } from '@/lib/appointments'
import { getSession } from '@/lib/commerce'
import { PageHeader } from '@/components/MarketplacePage'

export const Route = createFileRoute('/services/workspace/')({
  loader: async () => {
    if (!(await getSession()))
      throw redirect({
        to: '/services/login',
        search: { redirect: '/services/workspace' },
      })
    const providers = await providerList()
    return {
      providers,
      application: providers.length ? null : await providerApplication(),
    }
  },
  head: () => ({ meta: [{ title: 'Provider workspace | Localstead' }] }),
  component: WorkspaceList,
})

const roles = {
  owner: 'Owner',
  manager: 'Manager',
  scheduler: 'Scheduler',
} as const

const applicationNotes = {
  draft: 'Your application is saved as a draft. Submit it when you’re ready.',
  submitted:
    'Staff are reviewing your application. Check back here for their decision.',
  returned: 'Staff asked for a few changes before they can approve it.',
  rejected: 'This application wasn’t approved. You can read the reason.',
  approved: 'Approved. Your workspace is being set up.',
} as const

function WorkspaceList() {
  const { providers, application } = Route.useLoaderData()
  return (
    <main className="market-main market-page">
      <PageHeader
        eyebrow="For providers"
        title="Provider workspace"
        intro={
          providers.length
            ? 'Choose a workshop to manage its listings, hours, team and requests.'
            : 'Run your workshop on Localstead: publish services, set your hours and take bookings from nearby customers.'
        }
      />
      {providers.length ? (
        <div className="market-workspaces">
          {providers.map((provider) => (
            <Link
              className="market-card market-workspace-card"
              key={provider.slug}
              to="/services/workspace/$provider"
              params={{ provider: provider.slug }}
            >
              <span className="market-workspace-mark" aria-hidden="true">
                {provider.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="market-workspace-text">
                <h2>{provider.name}</h2>
                <span>Listings, hours and requests</span>
              </span>
              {provider.role && (
                <span className="market-role">
                  {roles[provider.role as keyof typeof roles] ?? provider.role}
                </span>
              )}
              <ArrowRight
                className="market-workspace-arrow"
                size={18}
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      ) : (
        <section className="market-onboard">
          <div className="market-onboard-copy">
            <span className="market-empty-icon" aria-hidden="true">
              <Store size={24} />
            </span>
            <h2>
              {application
                ? 'Your application'
                : 'Offer your services on Localstead'}
            </h2>
            <p>
              {application
                ? applicationNotes[
                    application.status as keyof typeof applicationNotes
                  ]
                : 'Tell us about your workshop and the ZIP codes you serve. Once staff approve it, you can publish services and start taking bookings.'}
            </p>
            <div className="market-empty-actions">
              <Link to="/services/apply" className="market-button">
                {application ? 'View application' : 'Offer a service'}
              </Link>
              <Link to="/services" className="market-button-quiet">
                See what customers see
              </Link>
            </div>
          </div>
          <ol className="market-steps">
            <li data-done={application ? true : undefined}>
              <ClipboardList size={18} aria-hidden="true" />
              <div>
                <strong>Apply</strong>
                <span>Business details, categories and ZIP coverage.</span>
              </div>
            </li>
            <li
              data-done={application?.status === 'approved' ? true : undefined}
            >
              <BadgeCheck size={18} aria-hidden="true" />
              <div>
                <strong>Staff review</strong>
                <span>
                  Staff check every application and may ask for changes.
                </span>
              </div>
            </li>
            <li>
              <Rocket size={18} aria-hidden="true" />
              <div>
                <strong>Publish and get booked</strong>
                <span>Add a listing, set hours and confirm requests.</span>
              </div>
            </li>
          </ol>
        </section>
      )}
    </main>
  )
}
