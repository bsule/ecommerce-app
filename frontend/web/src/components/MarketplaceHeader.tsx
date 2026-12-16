import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getRouteApi,
  Link,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import {
  BriefcaseBusiness,
  CalendarDays,
  LogOut,
  MapPin,
  Search,
  ShieldCheck,
  Store,
} from 'lucide-react'
import { useState } from 'react'
import { ThemePicker } from '@/components/ThemePicker'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { signOut } from '@/lib/commerce'

type Viewer = {
  username: string
  first_name?: string
  is_staff?: boolean
} | null

const root = getRouteApi('__root__')

const links = [
  {
    to: '/services',
    label: 'Browse',
    short: 'Browse',
    Icon: Search,
    exact: true,
  },
  {
    to: '/services/jobs',
    label: 'Jobs and quotes',
    short: 'Quotes',
    Icon: BriefcaseBusiness,
  },
  {
    to: '/services/appointments',
    label: 'My appointments',
    short: 'Bookings',
    Icon: CalendarDays,
  },
  {
    to: '/services/workspace',
    label: 'Provider workspace',
    short: 'Workspace',
    Icon: Store,
  },
] as const

export function MarketplaceHeader({ viewer }: { viewer: Viewer }) {
  return (
    <header className="market-topbar">
      <div className="market-topbar-inner">
        <Link to="/services" className="market-logo">
          <span className="market-logo-mark" aria-hidden="true">
            <MapPin size={18} />
          </span>
          Localstead
        </Link>
        <nav aria-label="Marketplace" className="market-nav">
          {links.map(({ to, label, short, Icon, ...options }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: 'exact' in options }}
              activeProps={{ 'aria-current': 'page' }}
            >
              <Icon size={17} aria-hidden="true" />
              <span className="market-nav-long">{label}</span>
              <span className="market-nav-short">{short}</span>
            </Link>
          ))}
        </nav>
        <div className="market-account">
          {viewer ? (
            <AccountMenu viewer={viewer} />
          ) : (
            <>
              <Link to="/services/login" className="market-account-link">
                Sign in
              </Link>
              <Link
                to="/services/signup"
                className="market-button market-account-join"
              >
                Join
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  )
}

function AccountMenu({ viewer }: { viewer: NonNullable<Viewer> }) {
  const { theme } = root.useLoaderData()
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const navigate = useNavigate()
  const client = useQueryClient()
  const leave = useMutation({
    mutationFn: () => signOut(),
    onSuccess: async () => {
      setOpen(false)
      client.clear()
      await router.invalidate()
      await navigate({ to: '/services' })
    },
  })
  const name = viewer.first_name || viewer.username
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger type="button" className="market-account-trigger">
        <span className="market-avatar" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="market-account-name">{name}</span>
        <span className="sr-only">, account menu</span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        className="market-palette market-menu"
        aria-label="Account"
      >
        <p className="market-menu-who">
          Signed in as <strong>{viewer.username}</strong>
        </p>
        <nav aria-label="Account shortcuts" className="market-menu-links">
          <Link to="/services/appointments" onClick={() => setOpen(false)}>
            <CalendarDays size={16} aria-hidden="true" /> My appointments
          </Link>
          <Link to="/services/jobs" onClick={() => setOpen(false)}>
            <BriefcaseBusiness size={16} aria-hidden="true" /> Jobs and quotes
          </Link>
          <Link to="/services/workspace" onClick={() => setOpen(false)}>
            <Store size={16} aria-hidden="true" /> Provider workspace
          </Link>
          {viewer.is_staff && (
            <Link to="/services/staff" onClick={() => setOpen(false)}>
              <ShieldCheck size={16} aria-hidden="true" /> Staff queues
            </Link>
          )}
        </nav>
        <div className="market-menu-theme">
          <p>Appearance</p>
          <ThemePicker theme={theme} />
        </div>
        <button
          type="button"
          className="market-menu-signout"
          disabled={leave.isPending}
          onClick={() => leave.mutate()}
        >
          <LogOut size={16} aria-hidden="true" /> Sign out
        </button>
        {leave.isError && <p role="alert">Couldn’t sign out. Try again.</p>}
      </PopoverContent>
    </Popover>
  )
}
