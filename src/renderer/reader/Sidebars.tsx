import { useEffect, useRef, useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import {
  BookOpen,
  Check,
  ChevronDown,
  Columns2,
  Columns3,
  Monitor,
  PanelRight,
  Sparkles,
} from 'lucide-react'
import { defaultPanelWidth } from '../../shared/model'
import type { Book, BookNavigation, SidebarLayout } from '../../shared/model'
import { PanelResize } from '../components/PanelResize'
import { IconButton, isTyping, Menu, MenuLabel, Segment } from '../components/UI'
import { useApp } from '../state'
import type { Panel } from './BookPanel'
import {
  chatPanelWidth,
  minimumChatWidth,
  minimumNavigationWidth,
  navigationLayout,
  sharedSidebar,
} from './viewer'

const layouts = [
  { value: 'automatic', label: 'Automatic', icon: Monitor },
  { value: 'shared', label: 'One sidebar', icon: PanelRight },
  { value: 'separate', label: 'Two sidebars', icon: Columns3 },
] as const

function LayoutMenu({
  value,
  change,
}: {
  value: SidebarLayout
  change: (layout: SidebarLayout) => void
}) {
  return (
    <Menu
      label="Sidebar layout"
      trigger={
        <IconButton label="Sidebar layout" className="sidebar-layout" side="bottom">
          <Columns2 size={17} />
          <ChevronDown size={11} />
        </IconButton>
      }
    >
      <MenuLabel>Sidebar layout</MenuLabel>
      <DropdownMenu.RadioGroup value={value} onValueChange={(v) => change(v as SidebarLayout)}>
        {layouts.map(({ value, label, icon: Icon }) => (
          <DropdownMenu.RadioItem key={value} value={value} className="menu-item">
            <Icon size={16} />
            <span className="grow">{label}</span>
            <span className="check-space">
              <DropdownMenu.ItemIndicator>
                <Check size={15} className="accent" />
              </DropdownMenu.ItemIndicator>
            </span>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </Menu>
  )
}

export function SidebarTabs({
  chat,
  navigate,
  converse,
}: {
  chat: boolean
  navigate: () => void
  converse: () => void
}) {
  return (
    <Segment
      label="Sidebar"
      value={chat ? 'chat' : 'navigation'}
      options={[
        { value: 'navigation', label: 'Navigation', icon: <BookOpen size={15} /> },
        { value: 'chat', label: 'Codex', icon: <Sparkles size={15} /> },
      ]}
      onChange={(value) => {
        if (value === 'chat' && !chat) converse()
        if (value === 'navigation' && chat) navigate()
      }}
    />
  )
}

// Keep the two open states independent. Narrowing the window only changes
// which panel is visible, so widening it can restore both without a write.
export function useSidebars(book: Book) {
  const {
    update,
    configure,
    library: { settings },
  } = useApp()
  const navigation: BookNavigation = book.navigation ?? { tab: 'contents', open: false }
  const lastTab = navigation.tab
  const [viewport, setViewport] = useState(innerWidth)
  const shared = sharedSidebar(navigation.layout, viewport)
  const [searching, setSearching] = useState(false)
  // Don't hide the field being edited when the panels fold together. This
  // takes precedence only until the reader explicitly picks another tab.
  const [editing, setEditing] = useState<BookNavigation['active']>()
  useEffect(() => {
    const resize = () => {
      if (!shared && sharedSidebar(navigation.layout, innerWidth)) {
        const field = isTyping(document.activeElement) ? document.activeElement : null
        if (field?.closest('.chat-pane')) {
          setSearching(false)
          setEditing('chat')
        } else setEditing(field?.closest('.book-panel') ? 'navigation' : undefined)
      }
      setViewport(innerWidth)
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [shared, navigation.layout])
  const navigationButton = useRef<HTMLButtonElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const askButton = useRef<HTMLButtonElement>(null)
  const chatOpen = !!book.chatOpen
  const active = editing ?? navigation.active
  const chat =
    chatOpen && (!shared || (!searching && (!navigation.open || active !== 'navigation')))
  const content: Panel | undefined = searching ? 'search' : navigation.open ? lastTab : undefined
  const panel = shared && chat ? undefined : content
  const rightNavigation = shared && !!panel
  const rightOpen = chat || rightNavigation
  // Each layout has its own divider positions. A deliberately maximized chat
  // stays maximized when the window first crosses the breakpoint.
  const preferred = shared
    ? (navigation.sharedWidth ?? (settings.chatWidth === 'full' ? 'full' : defaultPanelWidth))
    : settings.chatWidth
  const rightWidth = chatPanelWidth(preferred, viewport)
  const overlay = rightOpen && viewport - rightWidth < 380
  const left = navigationLayout(navigation.width, viewport, chat && !overlay ? rightWidth : 0)
  const docked = !shared && navigation.open && left.docked
  const pinned = rightNavigation || docked
  const save = (changes: Partial<BookNavigation>, chatOpen?: boolean) => {
    if (changes.active) setEditing(undefined)
    void update({
      type: 'edit',
      ids: [book.id],
      changes: {
        navigation: { ...navigation, ...changes },
        ...(chatOpen !== undefined && { chatOpen }),
      },
    })
  }
  const closeShared = () => {
    const trigger = chat ? askButton : searching ? searchButton : navigationButton
    setSearching(false)
    setEditing(undefined)
    save({ open: false }, false)
    // Both toolbar buttons reappear after close. Chromium can keep focus
    // on the hidden composer for a frame before moving it to the body.
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (active === document.body || active?.closest('[hidden]'))
        trigger.current?.focus({ preventScroll: true })
    })
  }
  const setPanel = (next?: Panel) => {
    if (!next && shared) return closeShared()
    if (!next && document.activeElement?.closest('.book-panel')) {
      const trigger = (searching && searchButton.current) || navigationButton.current
      trigger?.focus({ preventScroll: true })
    }
    setSearching(next === 'search')
    if (next === 'search') return
    const tab = next ?? lastTab
    if (
      tab === lastTab &&
      !!next === navigation.open &&
      !(next && chatOpen && active !== 'navigation')
    )
      return
    save({ tab, open: !!next, active: 'navigation' })
  }
  const setChat = (open: boolean) => {
    if (!open && shared) return closeShared()
    if (open) setSearching(false)
    if (open && navigation.open && (!pinned || active !== 'chat')) {
      save({ active: 'chat', open: shared || docked }, true)
    } else if (chatOpen !== open)
      void update({ type: 'edit', ids: [book.id], changes: { chatOpen: open } })
  }
  const dismissOverlay = () => {
    if (!panel) return
    if (!pinned || (rightNavigation && overlay)) setPanel(undefined)
    else if (searching) setSearching(false)
  }
  const menu = (
    <LayoutMenu
      value={navigation.layout ?? 'automatic'}
      change={(layout) => save({ layout, active: 'navigation' })}
    />
  )
  const rightDivider = (
    <PanelResize
      label={shared ? 'Resize sidebar' : 'Resize chat'}
      edge="left"
      width={rightWidth}
      min={Math.min(minimumChatWidth, viewport)}
      max={viewport}
      onResize={(width) => {
        const next = width >= viewport ? 'full' : width
        if (shared) save({ sharedWidth: next })
        else configure({ chatWidth: next })
      }}
    />
  )
  const leftDivider = (
    <PanelResize
      label="Resize navigation"
      edge="right"
      width={left.width}
      min={minimumNavigationWidth}
      max={left.max}
      onResize={(width) => save({ width })}
    />
  )
  return {
    chat,
    panel,
    content,
    shared,
    rightOpen,
    rightNavigation,
    overlay,
    pinned,
    docked,
    leftWidth: left.width,
    rightWidth,
    viewport,
    rightDivider,
    leftDivider,
    menu,
    lastTab,
    searching,
    navigationButton,
    searchButton,
    askButton,
    setChat,
    setPanel,
    dismissOverlay,
    endSearch: () => setSearching(false),
  }
}
