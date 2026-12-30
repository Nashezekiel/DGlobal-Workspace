'use client'

import { useEffect, useState, lazy, Suspense } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ClipboardList, MessageSquare, FileText, Bug, LogOut, Home, Bell, Menu, X, User, Trophy, Phone, Network, ClipboardCheck, CalendarDays, LineChart, CalendarCheck, Megaphone, MessagesSquare, Vote, Calendar } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { fetchMyAccess, type MyAccess } from '@/lib/access'
import { Button } from '@/components/ui/button'
import dgLogo from '@/app/DGlogo.png'

const NotificationBell = lazy(() => import('@/components/NotificationBell').then(m => ({ default: m.NotificationBell })))
const ProfileDropdown = lazy(() => import('@/components/ProfileDropdown').then(m => ({ default: m.ProfileDropdown })))
const GlobalSearch = lazy(() => import('@/components/GlobalSearch').then(m => ({ default: m.GlobalSearch })))

const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: Home },
  { href: '/my-tasks', label: 'My Tasks', icon: ClipboardList },
  { href: '/calendar', label: 'Calendar', icon: Calendar },
  { href: '/reviews', label: 'Reviews', icon: ClipboardCheck, reviewersOnly: true },
  { href: '/plans', label: 'Weekly Plans', icon: CalendarDays, plansOnly: true },
  { href: '/insights', label: 'Insights', icon: LineChart, insightsOnly: true },
  { href: '/achieved', label: 'Archived', icon: Trophy },
  { href: '/messages', label: 'Messages', icon: MessageSquare },
  { href: '/calls', label: 'Calls', icon: Phone, callsOnly: true },
  { href: '/attendance', label: 'Attendance', icon: CalendarCheck },
  { href: '/announcements', label: 'Announcements', icon: Megaphone },
  { href: '/voice', label: "Members' Voice", icon: MessagesSquare },
  { href: '/elections', label: 'Elections', icon: Vote },
  { href: '/structure', label: 'Our Structure', icon: Network },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/reports', label: 'Reports', icon: FileText },
  { href: '/report-bug', label: 'Report Bug', icon: Bug },
  { href: '/profile', label: 'Profile Settings', icon: User },
]

export default function WorkerLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [callsOn, setCallsOn] = useState(false)
  const [access, setAccess] = useState<MyAccess | null>(null)

  // Calls only shows once Admin has switched it on
  useEffect(() => {
    supabase.from('call_settings').select('enabled').eq('id', 1).maybeSingle()
      .then(({ data }) => setCallsOn(!!data?.enabled))
    // Reviews, Weekly Plans and Insights show only to the people who use them
    fetchMyAccess().then(setAccess)
  }, [])

  const visibleNav = navItems.filter(item =>
    (!item.callsOnly || callsOn) &&
    (!item.reviewersOnly || !!access?.is_reviewer) &&
    (!item.plansOnly || !!(access?.in_squad || access?.is_manager || access?.is_exec)) &&
    (!item.insightsOnly || !!(access?.is_exec || access?.is_reviewer))
  )

  const handleLogout = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Mobile sidebar overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-gray-200 flex flex-col shadow-sm transform transition-transform duration-300 ease-in-out ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} md:relative md:translate-x-0`}>
        {/* Logo */}
        <div className="p-6 border-b border-gray-200 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl overflow-hidden border border-purple-100 bg-white">
              <Image
                src={dgLogo}
                alt="DGG logo"
                width={40}
                height={40}
                className="h-full w-full object-contain"
                priority
              />
            </div>
            <div>
              <h1 className="text-lg font-bold text-gray-900 truncate">DGG Workspace</h1>
              <p className="text-xs text-gray-500">Task Management</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Close menu"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4 overflow-y-auto" aria-label="Main navigation">
          <ul className="space-y-1">
            {visibleNav.map(({ href, label, icon: Icon }) => {
              const isActive = pathname === href
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 ${
                      isActive
                        ? 'bg-purple-50 text-purple-700 border-l-4 border-purple-600'
                        : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                  >
                    <Icon className="mr-3 h-5 w-5" />
                    {label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        {/* User Section */}
        <div className="p-4 border-t border-gray-200">
          <button
            onClick={handleLogout}
            className="flex items-center w-full px-3 py-2.5 text-sm font-medium text-gray-700 rounded-lg hover:bg-red-50 hover:text-red-700 transition-all duration-200"
          >
            <LogOut className="mr-3 h-5 w-5" />
            Logout
          </button>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="bg-white border-b border-gray-200 px-4 md:px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-y-4 gap-x-2">
            {/* Left side: Menu toggle + Title */}
            <div className="flex items-center space-x-3">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden -ml-2 text-gray-600 hover:text-brand-purple hover:bg-purple-50"
                aria-label="Open menu"
                onClick={() => setMobileMenuOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </Button>
              <h2 className="text-lg font-semibold text-gray-900 truncate max-w-[150px] sm:max-w-none">
                {navItems.find(item => item.href === pathname)?.label || 'Dashboard'}
              </h2>
            </div>
            
            {/* Right side icons (always on top row next to title) */}
            <div className="flex items-center space-x-2 order-2 md:order-3">
              <Suspense fallback={<div className="w-9 h-9 bg-gray-200 animate-pulse rounded-full" />}>
                <NotificationBell />
              </Suspense>
              <Suspense fallback={<div className="w-9 h-9 bg-gray-200 animate-pulse rounded-full" />}>
                <ProfileDropdown />
              </Suspense>
            </div>

            {/* Search Bar (wraps to full width on mobile, inline on desktop) */}
            <div className="w-full order-3 md:order-2 md:w-auto md:ml-auto">
              <Suspense fallback={<div className="w-full md:w-40 h-9 bg-gray-200 animate-pulse rounded-md" />}>
                <GlobalSearch />
              </Suspense>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto bg-gray-50">
          <div className="p-4 md:p-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}