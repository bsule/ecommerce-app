import { createFileRoute, redirect } from '@tanstack/react-router'
import { ServiceAppointments } from '@/components/ServiceAppointments'
import { customerBookings } from '@/lib/appointments'
import { MarketplaceError } from '@/components/MarketplaceError'
import { NotificationSettings } from '@/components/NotificationSettings'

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
  component: Appointments,
  errorComponent: () => <MarketplaceError title="Appointments couldn’t load" />,
})

function Appointments() {
  const { bookings, now } = Route.useLoaderData()
  return (
    <main className="market-main market-detail">
      <h1>My appointments</h1>
      <NotificationSettings />
      <ServiceAppointments bookings={bookings} now={now} />
    </main>
  )
}
