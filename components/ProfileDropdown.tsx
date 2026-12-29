'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { User, LogOut, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase/client'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export function ProfileDropdown() {
  const router = useRouter()
  const [user, setUser] = useState<{ full_name: string; email?: string; role?: string; avatar_url?: string; isAdmin: boolean }>({
    full_name: 'User',
    isAdmin: false,
  })

  useEffect(() => {
    const loadUser = async () => {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) return

      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name, role, job_role, avatar_url')
        .eq('id', authUser.id)
        .single()

      const isAdmin = profile?.role === 'admin'
      // The admin sign-in account is private: never show its name or email in the UI.
      setUser(isAdmin
        ? { full_name: 'Admin', isAdmin: true, avatar_url: profile?.avatar_url }
        : {
            full_name: profile?.full_name || 'User',
            email: authUser.email || undefined,
            role: profile?.job_role || profile?.role || undefined,
            avatar_url: profile?.avatar_url,
            isAdmin: false,
          })
    }
    loadUser()
  }, [])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" aria-label="Account menu" className="flex items-center gap-2 hover:bg-brand-purple/10 hover:text-brand-purple">
          {user.avatar_url ? (
            <Image
              src={user.avatar_url}
              alt="Profile"
              width={24}
              height={24}
              unoptimized
              className="h-6 w-6 rounded-full object-cover border border-brand-purple/20"
            />
          ) : (
            <User className="h-4 w-4 text-brand-purple" />
          )}
          <span className="hidden sm:block font-medium text-brand-purple">{user.full_name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem>
          <div className="flex flex-col">
            <span className="font-semibold text-brand-purple">{user.full_name}</span>
            {user.email && <span className="text-xs text-gray-500">{user.email}</span>}
            {user.role && <span className="text-xs font-medium text-brand-gold mt-0.5 capitalize">{user.role}</span>}
          </div>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="focus:bg-brand-purple/10 focus:text-brand-purple cursor-pointer" onClick={() => router.push(user.isAdmin ? '/admin/profile' : '/profile')}>
          <Settings className="h-4 w-4 mr-2" />
          Profile Settings
        </DropdownMenuItem>
        <DropdownMenuItem className="focus:bg-red-50 focus:text-red-600 text-red-600 cursor-pointer" onClick={handleSignOut}>
          <LogOut className="h-4 w-4 mr-2" />
          Sign Out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
