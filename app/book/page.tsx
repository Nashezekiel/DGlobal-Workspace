import type { Metadata } from 'next'
import { BookingForm } from '@/components/bookings/BookingForm'

export const metadata: Metadata = {
  title: 'Book a meeting | D-Global Growthfield',
  description: 'Book a meeting with the D-Global Growthfield team.',
}

export default function BookPage() {
  return <BookingForm />
}
