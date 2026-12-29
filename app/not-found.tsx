import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold text-brand-purple">404</p>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Page not found</h1>
        <p className="mt-2 text-gray-600">This page doesn&apos;t exist or has moved.</p>
        <Link
          href="/login"
          className="mt-6 inline-flex rounded-lg bg-brand-purple px-4 py-2 text-sm font-semibold text-white hover:bg-brand-purple/90"
        >
          Back to DGG Workspace
        </Link>
      </div>
    </main>
  )
}
