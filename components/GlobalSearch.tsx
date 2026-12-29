'use client'

import { useState, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase/client'
import { Search, X, FileText, MessageSquare, Bug, User } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useRouter } from 'next/navigation'

interface SearchResult {
  id: string
  type: 'task' | 'message' | 'bug' | 'user'
  title: string
  description?: string
  url: string
  metadata?: {
    status?: string
    priority?: string
    severity?: string
  }
}

export function GlobalSearch() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const latestRequest = useRef(0)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setOpen(true)
      }
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (!query.trim()) {
      setResults([])
      return
    }

    const searchTimeout = setTimeout(() => {
      performSearch(query)
    }, 300)

    return () => clearTimeout(searchTimeout)
  }, [query])

  const performSearch = async (searchQuery: string) => {
    const requestId = ++latestRequest.current
    setIsLoading(true)
    setSearchError(false)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // Escape LIKE wildcards so the search is literal.
      const term = `%${searchQuery.trim().replace(/[\\%_]/g, c => `\\${c}`)}%`

      const [tasksRes, roomsRes, bugsRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('id,title,description,status,priority')
          .or(`assigned_to.eq.${user.id},and(assigned_role.eq.worker,assigned_to.is.null)`)
          .ilike('title', term)
          .order('created_at', { ascending: false })
          .limit(8),
        supabase.from('rooms').select('id,name,description').ilike('name', term).limit(5),
        supabase
          .from('bug_reports')
          .select('id,title,description,severity')
          .eq('reported_by', user.id)
          .ilike('title', term)
          .limit(5),
      ])

      if (requestId !== latestRequest.current) return // a newer search is running
      if (tasksRes.error && roomsRes.error && bugsRes.error) setSearchError(true)

      const found: SearchResult[] = [
        ...(tasksRes.data || []).map(t => ({
          id: `task-${t.id}`,
          type: 'task' as const,
          title: t.title,
          description: t.description || undefined,
          url: t.status === 'achieved' ? '/achieved' : '/my-tasks',
          metadata: { status: t.status, priority: t.priority },
        })),
        ...(roomsRes.data || []).map(r => ({
          id: `room-${r.id}`,
          type: 'message' as const,
          title: `#${r.name}`,
          description: r.description || undefined,
          url: '/messages',
        })),
        ...(bugsRes.data || []).map(b => ({
          id: `bug-${b.id}`,
          type: 'bug' as const,
          title: b.title,
          description: b.description || undefined,
          url: '/report-bug',
          metadata: { severity: b.severity },
        })),
      ]
      setResults(found)
    } catch (error) {
      console.error('Search error:', error)
      if (requestId === latestRequest.current) setSearchError(true)
    } finally {
      if (requestId === latestRequest.current) setIsLoading(false)
    }
  }

  const handleResultClick = (result: SearchResult) => {
    router.push(result.url)
    setOpen(false)
    setQuery('')
  }

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'task':
        return <FileText className="h-4 w-4 text-blue-600" />
      case 'message':
        return <MessageSquare className="h-4 w-4 text-green-600" />
      case 'bug':
        return <Bug className="h-4 w-4 text-red-600" />
      case 'user':
        return <User className="h-4 w-4 text-purple-600" />
      default:
        return <Search className="h-4 w-4 text-gray-600" />
    }
  }

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'task':
        return 'bg-blue-100 text-blue-700'
      case 'message':
        return 'bg-green-100 text-green-700'
      case 'bug':
        return 'bg-red-100 text-red-700'
      case 'user':
        return 'bg-purple-100 text-purple-700'
      default:
        return 'bg-gray-100 text-gray-700'
    }
  }

  return (
    <>
      <Button
        variant="outline"
        className="w-full md:w-64 justify-start text-muted-foreground"
        aria-label="Search (Ctrl+K)"
        onClick={() => setOpen(true)}
      >
        <Search className="h-4 w-4 mr-2" />
        Search...
        <kbd className="ml-auto pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-100">
          <span>⌘</span>K
        </kbd>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-0 max-w-2xl">
          <div className="flex items-center border-b px-3">
            <Search className="h-4 w-4 mr-2 text-muted-foreground" />
            <Input
              placeholder="Search your tasks, chat rooms and bug reports..."
              aria-label="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="border-0 focus-visible:ring-0 h-12"
              autoFocus
            />
            {query && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

          <div className="max-h-[400px] overflow-y-auto p-2">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <div className="text-sm text-muted-foreground">Searching...</div>
              </div>
            ) : searchError ? (
              <div role="alert" className="py-8 text-center text-sm text-red-600">
                Search isn&apos;t available right now. Please try again.
              </div>
            ) : query.trim() && results.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Search className="h-12 w-12 text-muted-foreground mb-4" />
                <p className="text-sm text-muted-foreground">
                  No results found for &quot;{query}&quot;
                </p>
              </div>
            ) : !query.trim() ? (
              <div className="p-4">
                <p className="text-sm text-muted-foreground mb-4">Quick shortcuts:</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    className="justify-start h-auto py-3"
                    onClick={() => {
                      router.push('/my-tasks')
                      setOpen(false)
                    }}
                  >
                    <FileText className="h-4 w-4 mr-2" />
                    <div className="text-left">
                      <div className="text-sm font-medium">My Tasks</div>
                      <div className="text-xs text-muted-foreground">View and manage tasks</div>
                    </div>
                  </Button>
                  <Button
                    variant="outline"
                    className="justify-start h-auto py-3"
                    onClick={() => {
                      router.push('/messages')
                      setOpen(false)
                    }}
                  >
                    <MessageSquare className="h-4 w-4 mr-2" />
                    <div className="text-left">
                      <div className="text-sm font-medium">Messages</div>
                      <div className="text-xs text-muted-foreground">Team communication</div>
                    </div>
                  </Button>
                  <Button
                    variant="outline"
                    className="justify-start h-auto py-3"
                    onClick={() => {
                      router.push('/report-bug')
                      setOpen(false)
                    }}
                  >
                    <Bug className="h-4 w-4 mr-2" />
                    <div className="text-left">
                      <div className="text-sm font-medium">Report Bug</div>
                      <div className="text-xs text-muted-foreground">Report an issue</div>
                    </div>
                  </Button>
                  <Button
                    variant="outline"
                    className="justify-start h-auto py-3"
                    onClick={() => {
                      router.push('/profile')
                      setOpen(false)
                    }}
                  >
                    <User className="h-4 w-4 mr-2" />
                    <div className="text-left">
                      <div className="text-sm font-medium">Profile</div>
                      <div className="text-xs text-muted-foreground">Manage settings</div>
                    </div>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {results.map((result) => (
                  <Card
                    key={result.id}
                    className="cursor-pointer hover:bg-gray-50 transition-colors"
                    onClick={() => handleResultClick(result)}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-start gap-3">
                        <div className="mt-1">{getTypeIcon(result.type)}</div>
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-medium text-sm">{result.title}</span>
                            <Badge className={`text-xs ${getTypeColor(result.type)}`}>
                              {result.type}
                            </Badge>
                          </div>
                          {result.description && (
                            <p className="text-xs text-muted-foreground line-clamp-1">
                              {result.description}
                            </p>
                          )}
                          {result.metadata && (
                            <div className="flex gap-2 mt-1">
                              {result.metadata.status && (
                                <Badge variant="outline" className="text-xs">
                                  {result.metadata.status}
                                </Badge>
                              )}
                              {result.metadata.priority && (
                                <Badge variant="outline" className="text-xs">
                                  {result.metadata.priority}
                                </Badge>
                              )}
                              {result.metadata.severity && (
                                <Badge variant="outline" className="text-xs">
                                  {result.metadata.severity}
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
