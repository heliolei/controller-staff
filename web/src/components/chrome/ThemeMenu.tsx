// Five-theme picker, on the home page only (#20): a control on the density row, styled like the density segment.
// It used to be position:fixed at the top right, inside the window's 33px drag strip, where a press moved the window (#110).
import { Check, ChevronDown } from 'lucide-react'
import { useStore } from '@/store'
import { THEMES } from '@/store/prefs'
import { cn } from '@/lib/cn'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'

export default function ThemeMenu() {
  const theme = useStore(s => s.theme), setTheme = useStore(s => s.setTheme)
  const cur = THEMES.find(t => t.id === theme) ?? THEMES[0]
  return (
    <div id="theme" className="text-meta">
      <DropdownMenu>
        <DropdownMenuTrigger className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-line bg-panel px-2 py-px text-mute outline-none select-none hover:text-fg">
          <span className="size-2.5 rounded-full shadow-[inset_0_0_0_1px_var(--line)]" style={{ background: cur.sw }} />{cur.name}<ChevronDown className="size-2.5 opacity-70" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {THEMES.map(t => (
            <DropdownMenuItem key={t.id} onSelect={() => setTheme(t.id)}>
              <span className="size-3.5 rounded-full shadow-[inset_0_0_0_1px_var(--line)]" style={{ background: t.sw }} />{t.name}
              <Check className={cn('ml-auto size-3 text-acc', t.id !== theme && 'invisible')} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
