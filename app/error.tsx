'use client'

import { useEffect } from 'react'

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Page error:', error.digest || error.message)
  }, [error])

  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <div role="alert" className="max-w-md text-center">
        <h1 className="text-2xl font-bold text-gray-900">Something went wrong</h1>
        <p className="mt-2 text-gray-600">Please try again. If it keeps happening, report it from the Report Bug page.</p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex rounded-lg bg-brand-purple px-4 py-2 text-sm font-semibold text-white hover:bg-brand-purple/90"
        >
          Try again
        </button>
      </div>
    </main>
  )
}
