/**
 * Next.js uses thrown errors for redirect(), notFound() and dynamic rendering.
 * A try/catch around page code must re-throw them, or redirects silently break.
 */
export function rethrowIfNextError(error: unknown): void {
  const digest = (error as { digest?: unknown } | null)?.digest
  if (
    typeof digest === 'string' &&
    (digest.startsWith('NEXT_REDIRECT') || digest === 'NEXT_NOT_FOUND' || digest === 'DYNAMIC_SERVER_USAGE')
  ) {
    throw error
  }
}
