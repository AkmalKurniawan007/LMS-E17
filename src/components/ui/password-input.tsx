"use client"

import { useState, type ComponentPropsWithoutRef } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Input } from '@/components/ui/input'

export function PasswordInput({ showLabel, hideLabel, native, className, ...input }: Omit<ComponentPropsWithoutRef<'input'>, 'type'> & {
  showLabel: string
  hideLabel: string
  native?: boolean
}) {
  const [visible, setVisible] = useState(false)
  const Field = native ? 'input' : Input
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="relative">
      <Field {...input} type={visible ? 'text' : 'password'} className={`${className ?? ''} pr-12`} />
      <button
        type="button"
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        disabled={input.disabled}
        onClick={() => setVisible(shown => !shown)}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg text-slate-600 hover:text-slate-950 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current disabled:opacity-50"
      >
        <Icon className="size-5" aria-hidden />
      </button>
    </div>
  )
}
