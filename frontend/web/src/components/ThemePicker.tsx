import { useRouter } from '@tanstack/react-router'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { setTheme } from '@/lib/theme'

const options = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'Follow system', Icon: Monitor },
] as const

type Theme = (typeof options)[number]['value']

export function ThemePicker({ theme }: { theme: Theme }) {
  const router = useRouter()
  const [pending, setPending] = useState<Theme>()
  const [failed, setFailed] = useState(false)

  async function change(value: Theme) {
    setPending(value)
    setFailed(false)
    document.documentElement.setAttribute('data-theme', value)
    try {
      await setTheme({ data: value })
      await router.invalidate()
    } catch {
      document.documentElement.setAttribute('data-theme', theme)
      setFailed(true)
    } finally {
      setPending(undefined)
    }
  }

  return (
    <fieldset className="theme-picker" disabled={pending !== undefined}>
      <legend className="sr-only">Color theme</legend>
      {options.map(({ value, label, Icon }) => (
        <label key={value} title={label}>
          <input
            className="sr-only"
            type="radio"
            name="store-color-theme"
            aria-label={label}
            checked={(pending ?? theme) === value}
            onChange={() => void change(value)}
          />
          <Icon size={16} aria-hidden="true" />
          <span>{value === 'system' ? 'Auto' : label}</span>
        </label>
      ))}
      {failed && (
        <span role="alert" className="theme-error">
          Theme could not be saved.
        </span>
      )}
    </fieldset>
  )
}
