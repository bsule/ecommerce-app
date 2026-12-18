import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { BriefcaseBusiness, CalendarDays, Search } from 'lucide-react'
import { ServiceAppointments } from '@/components/ServiceAppointments'
import { customerBookings } from '@/lib/appointments'
import { MarketplaceError } from '@/components/MarketplaceError'
import { NotificationSettings } from '@/components/NotificationSettings'
import { EmptyState, PageHeader } from '@/components/MarketplacePage'

export const Route = createFileRoute('/services/appointments')({
  loader: async () => {
    const appointments = await customerBookings()
    if (!appointments)
      throw redirect({
        to: '/services/login',
        search: { redirect: '/services/appointments' },
      })
    return appointments
  },
  head: () => ({ meta: [{ title: 'My appointments | Localstead' }] }),
  component: Appointments,
  errorComponent: () => <MarketplaceError title="Appointments couldn’t load" />,
})

function Appointments() {
  const { bookings, now } = Route.useLoaderData()
  const active = bookings.filter((booking) =>
    booking.status === 'requested'
      ? Date.parse(booking.deadline) > now
      : booking.status === 'confirmed' && Date.parse(booking.end) > now,
  )
  const past = bookings.filter((booking) => !active.includes(booking))
  return (
    <main className="market-main market-page">
      <PageHeader
        eyebrow="Your bookings"
        title="My appointments"
        intro="Requests, confirmed visits and everything you’ve booked before, in one place."
        actions={
          <Link to="/services" className="market-button">
            <Search size={16} aria-hidden="true" /> Book a service
          </Link>
        }
      />
      <div className="market-page-grid">
        <div className="market-page-main">
          {bookings.length === 0 ? (
            <EmptyState
              Icon={CalendarDays}
              title="No appointments yet"
              actions={
                <>
                  <Link to="/services" className="market-button">
                    Find a service
                  </Link>
                  <Link to="/services/jobs" className="market-button-quiet">
                    Request a quote
                  </Link>
                </>
              }
            >
              Book a time with a local workshop, or describe a job and compare
              private quotes. Your requests will show up here.
            </EmptyState>
          ) : (
            <>
              <section aria-labelledby="upcoming-heading">
                <h2 id="upcoming-heading" className="market-heading">
                  Upcoming and requested{' '}
                  <span className="market-count">{active.length}</span>
                </h2>
                {active.length ? (
                  <ServiceAppointments bookings={active} now={now} />
                ) : (
                  <p className="market-muted-card">
                    Nothing coming up.{' '}
                    <Link to="/services">Book something new</Link>.
                  </p>
                )}
              </section>
              {past.length > 0 && (
                <section aria-labelledby="past-heading">
                  <h2 id="past-heading" className="market-heading">
                    Past and cancelled{' '}
                    <span className="market-count">{past.length}</span>
                  </h2>
                  <ServiceAppointments bookings={past} now={now} />
                </section>
              )}
            </>
          )}
        </div>
        <aside className="market-page-side">
          <NotificationSettings />
          <div className="market-side-card">
            <span className="market-side-icon" aria-hidden="true">
              <BriefcaseBusiness size={18} />
            </span>
            <h2>Need someone to come to you?</h2>
            <p>
              Post a job with your ZIP code and get private quotes from nearby
              workshops that visit customers.
            </p>
            <Link to="/services/jobs">Request a quote →</Link>
          </div>
        </aside>
      </div>
    </main>
  )
}
