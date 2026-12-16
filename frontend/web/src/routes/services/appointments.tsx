import { createFileRoute, redirect } from '@tanstack/react-router'
import { ServiceAppointments } from '@/components/ServiceAppointments'
import { customerBookings } from '@/lib/appointments'
import { getSession } from '@/lib/commerce'

export const Route = createFileRoute('/services/appointments')({
  loader: async () => {
    if (!(await getSession()))
      throw redirect({
        to: '/login',
        search: { redirect: '/services/appointments' },
      })
    return customerBookings()
  },
  component: Appointments,
})

function Appointments() {
  const { bookings, now } = Route.useLoaderData()
  return (
    <main className="market-main market-detail">
      <h1>My appointments</h1>
      <ServiceAppointments bookings={bookings} now={now} />
    </main>
  )
}
