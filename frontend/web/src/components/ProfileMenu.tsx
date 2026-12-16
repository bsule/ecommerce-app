import { Link } from '@tanstack/react-router'
import { ArrowUpRight, UserRound } from 'lucide-react'
import { useState, type ComponentProps } from 'react'
import { ThemePicker } from '@/components/ThemePicker'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'

export function ProfileMenu({ theme }: ComponentProps<typeof ThemePicker>) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        aria-label="Profile"
        className="profile-trigger"
      >
        <UserRound size={20} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        aria-label="Profile settings"
        className="profile-panel"
      >
        <Link
          to="/account"
          className="profile-account"
          onClick={() => setOpen(false)}
        >
          <UserRound size={17} aria-hidden="true" />
          Your account
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
        <div className="profile-appearance">
          <p>Appearance</p>
          <ThemePicker theme={theme} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
