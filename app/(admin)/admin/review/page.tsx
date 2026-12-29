import { redirect } from 'next/navigation'

// The review queue lives at /admin/tasks/review. Keep this path working for old links.
export default function LegacyReviewRedirect() {
  redirect('/admin/tasks/review')
}
