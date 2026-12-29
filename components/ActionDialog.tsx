'use client'

import { useCallback, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'

type Request =
  | { kind: 'confirm'; title: string; message?: string; confirmLabel?: string; destructive?: boolean }
  | {
      kind: 'prompt'
      title: string
      message?: string
      label: string
      confirmLabel?: string
      destructive?: boolean
      /** Return an error message to block submit, or null when valid. */
      validate?: (value: string) => string | null
    }

type Resolver = (value: string | boolean | null) => void

/**
 * In-app replacement for window.confirm / window.prompt.
 * Usage: const { confirm, prompt, dialog } = useActionDialog(); render {dialog} once.
 */
export function useActionDialog() {
  const [request, setRequest] = useState<Request | null>(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const resolver = useRef<Resolver | null>(null)

  const close = useCallback((result: string | boolean | null) => {
    resolver.current?.(result)
    resolver.current = null
    setRequest(null)
    setValue('')
    setError(null)
  }, [])

  const confirm = useCallback(
    (opts: Omit<Extract<Request, { kind: 'confirm' }>, 'kind'>) =>
      new Promise<boolean>(resolve => {
        resolver.current = v => resolve(v === true)
        setRequest({ kind: 'confirm', ...opts })
      }),
    []
  )

  const prompt = useCallback(
    (opts: Omit<Extract<Request, { kind: 'prompt' }>, 'kind'>) =>
      new Promise<string | null>(resolve => {
        resolver.current = v => resolve(typeof v === 'string' ? v : null)
        setRequest({ kind: 'prompt', ...opts })
      }),
    []
  )

  const submit = () => {
    if (!request) return
    if (request.kind === 'confirm') return close(true)
    const trimmed = value.trim()
    const problem = request.validate ? request.validate(trimmed) : trimmed ? null : 'This field is required.'
    if (problem) {
      setError(problem)
      return
    }
    close(trimmed)
  }

  const dialog = (
    <Dialog open={!!request} onOpenChange={open => { if (!open) close(request?.kind === 'confirm' ? false : null) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          {request?.message && <DialogDescription>{request.message}</DialogDescription>}
        </DialogHeader>
        {request?.kind === 'prompt' && (
          <div className="space-y-2">
            <Label htmlFor="action-dialog-input">{request.label}</Label>
            <Textarea
              id="action-dialog-input"
              autoFocus
              rows={4}
              value={value}
              onChange={e => { setValue(e.target.value); setError(null) }}
              aria-invalid={!!error}
              aria-describedby={error ? 'action-dialog-error' : undefined}
            />
            {error && (
              <p id="action-dialog-error" role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => close(request?.kind === 'confirm' ? false : null)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={request?.destructive ? 'destructive' : 'default'}
            className={request?.destructive ? '' : 'bg-brand-purple hover:bg-brand-purple/90 text-white'}
            onClick={submit}
          >
            {request?.confirmLabel || 'Confirm'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { confirm, prompt, dialog }
}
