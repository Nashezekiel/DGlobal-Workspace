'use client'

import { useEffect, useState, lazy, Suspense } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ClipboardList, MessageSquare, FileText, Bug, LogOut, Home, Bell, Menu, X, User, Trophy, Phone, Network, ClipboardCheck, CalendarDays, LineChart, CalendarCheck, Megaphone, MessagesSquare, Vote, Calendar, CalendarClock } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { fetchMyAccess, type MyAccess } from '@/lib/access'
import { Button } from '@/components/ui/button'
import dgLogo from '@/app/DGlogo.png'

const NotificationBell = lazy(() => import('@/components/NotificationBell').then(m => ({ default: m.NotificationBell })))
const ProfileDropdown = lazy(() => import('@/components/ProfileDropdown').then(m => ({ default: m.ProfileDropdown })))
const GlobalSearch = lazy(() => import('@/components/GlobalSearch').then(m => ({ default: m.GlobalSearch })))

type NavGroup = 'main' | 'work' | 'lead' | 'team' | 'company'

const GROUP_TITLE: Record<NavGroup, string | null> = {
  main: null,
  work: 'My work',
  lead: 'Leading',
  team: 'Team',
  company: 'Company',
}

// workOnly: hidden for the CEO / Directorate unless Admin has given them tasks of their own.
const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: Home, group: 'main' as NavGroup },
  { href: '/calendar', label: 'Calendar', icon: Calendar, group: 'main' as NavGroup },
  { href: '/messages', label: 'Messages', icon: MessageSquare, group: 'main' as NavGroup },
  { href: '/notifications', label: 'Notifications', icon: Bell, group: 'main' as NavGroup },
  { href: '/my-tasks', label: 'My Tasks', icon: ClipboardList, group: 'work' as NavGroup, workOnly: true },
  { href: '/achieved', label: 'Archived', icon: Trophy, group: 'work' as NavGroup, workOnly: true },
  { href: '/reports', label: 'Reports', icon: FileText, group: 'work' as NavGroup, workOnly: true },
  { href: '/calls', label: 'Calls', icon: Phone, group: 'work' as NavGroup, callsOnly: true },
  { href: '/bookings', label: 'Bookings', icon: CalendarClock, group: 'lead' as NavGroup, bookingsOnly: true },
  { href: '/reviews', label: 'Reviews', icon: ClipboardCheck, group: 'lead' as NavGroup, reviewersOnly: true },
  { href: '/insights', label: 'Insights', icon: LineChart, group: 'lead' as NavGroup, insightsOnly: true },
  { href: '/plans', label: 'Weekly Plans', icon: CalendarDays, group: 'team' as NavGroup, plansOnly: true },
  { href: '/attendance', label: 'Attendance', icon: CalendarCheck, group: 'team' as NavGroup },
  { href: '/announcements', label: 'Announcements', icon: Megaphone, group: 'team' as NavGroup },
  { href: '/voice', label: "Members' Voice", icon: MessagesSquare, group: 'team' as NavGroup },
  { href: '/elections', label: 'Elections', icon: Vote, group: 'team' as NavGroup },
  { href: '/structure', label: 'Our Structure', icon: Network, group: 'company' as NavGroup },
  { href: '/report-bug', label: 'Report Bug', icon: Bug, group: 'company' as NavGroup },
  { href: '/profile', label: 'Profile Settings', icon: User, group: 'company' as NavGroup },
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
  const [hasOwnTasks, setHasOwnTasks] = useState(true)

  // Calls only shows once Admin has switched it on
  useEffect(() => {
    supabase.from('call_settings').select('enabled').eq('id', 1).maybeSingle()
      .then(({ data }) => setCallsOn(!!data?.enabled))
    // Reviews, Weekly Plans and Insights show only to the people who use them
    fetchMyAccess().then(setAccess)
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { count } = await supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('assigned_to', user.id)
      setHasOwnTasks((count ?? 0) > 0)
    })
  }, [])

  const visibleNav = navItems.filter(item =>
    (!item.callsOnly || callsOn) &&
    (!item.reviewersOnly || !!access?.is_reviewer) &&
    (!item.plansOnly || !!(access?.in_squad || access?.is_manager || access?.is_exec)) &&
    (!item.insightsOnly || !!(access?.is_exec || access?.is_reviewer)) &&
    (!item.bookingsOnly || !!access?.can_bookings) &&
    (!item.workOnly || !(access?.level && access.level <= 2) || hasOwnTasks || pathname === item.href)
  )
  const navSections = (Object.keys(GROUP_TITLE) as NavGroup[])
    .map(g => ({ group: g, title: GROUP_TITLE[g], items: visibleNav.filter(i => i.group === g) }))
    .filter(sec => sec.items.length > 0)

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
          {navSections.map(sec => (
          <div key={sec.group} className="mb-3">
          {sec.title && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{sec.title}</p>}
          <ul className="space-y-1">
            {sec.items.map(({ href, label, icon: Icon }) => {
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
          </div>
          ))}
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