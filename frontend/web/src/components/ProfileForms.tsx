import { useForm } from '@tanstack/react-form'
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { changePassword, updateProfile } from '@/lib/commerce'
import type { components } from '@/lib/api/schema.gen'

export function ProfileForms({
  user,
}: {
  user: components['schemas']['User']
}) {
  const router = useRouter()
  const [profileStatus, setProfileStatus] = useState('')
  const [passwordStatus, setPasswordStatus] = useState('')
  const profile = useForm({
    defaultValues: {
      first_name: user.first_name ?? '',
      last_name: user.last_name ?? '',
      email: user.email,
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await updateProfile({ data: value })
        setProfileStatus(result.error ?? 'Profile saved.')
        if (result.user) await router.invalidate()
      } catch {
        setProfileStatus('Unable to update your profile.')
      }
    },
  })
  const password = useForm({
    defaultValues: { current_password: '', new_password: '' },
    onSubmit: async ({ value, formApi }) => {
      try {
        const result = await changePassword({ data: value })
        setPasswordStatus(result.error ?? 'Password changed.')
        if (result.ok) formApi.reset()
      } catch {
        setPasswordStatus('Unable to change your password.')
      }
    },
  })
  return (
    <div className="detail">
      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault()
          void profile.handleSubmit()
        }}
      >
        <h2>Profile</h2>
        {(
          [
            ['first_name', 'First name', 'given-name'],
            ['last_name', 'Last name', 'family-name'],
            ['email', 'Email', 'email'],
          ] as const
        ).map(([name, label, autocomplete]) => (
          <profile.Field
            key={name}
            name={name}
            validators={
              name === 'email'
                ? { onBlur: z.email('Enter a valid email address.') }
                : undefined
            }
          >
            {(field) => (
              <label>
                {label}
                <input
                  type={name === 'email' ? 'email' : 'text'}
                  required={name === 'email'}
                  autoComplete={autocomplete}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
                {!field.state.meta.isValid && (
                  <span role="alert">
                    {field.state.meta.errors
                      .map((error) => error?.message)
                      .join(' ')}
                  </span>
                )}
              </label>
            )}
          </profile.Field>
        ))}
        <profile.Subscribe selector={(state) => state.isSubmitting}>
          {(pending) => (
            <button type="submit" className="button" disabled={pending}>
              Save profile
            </button>
          )}
        </profile.Subscribe>
        <p role="status">{profileStatus}</p>
      </form>
      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault()
          void password.handleSubmit()
        }}
      >
        <h2>Change password</h2>
        {(
          [
            ['current_password', 'Current password', 'current-password'],
            ['new_password', 'New password', 'new-password'],
          ] as const
        ).map(([name, label, autocomplete]) => (
          <password.Field key={name} name={name}>
            {(field) => (
              <label>
                {label}
                <input
                  type="password"
                  required
                  minLength={name === 'new_password' ? 8 : 1}
                  autoComplete={autocomplete}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
              </label>
            )}
          </password.Field>
        ))}
        <password.Subscribe selector={(state) => state.isSubmitting}>
          {(pending) => (
            <button type="submit" className="button" disabled={pending}>
              Change password
            </button>
          )}
        </password.Subscribe>
        <p role="status">{passwordStatus}</p>
      </form>
    </div>
  )
}
