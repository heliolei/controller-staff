// shadcn DropdownMenu (copied source, trimmed to what the board uses), on @radix-ui/react-dropdown-menu.
import * as React from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { cn } from '@/lib/cn'

export const DropdownMenu = DropdownMenuPrimitive.Root
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger

export function DropdownMenuContent({ className, sideOffset = 6, ...p }: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content sideOffset={sideOffset}
        className={cn('z-50 min-w-38 rounded-md border border-line bg-panel p-1 text-body text-fg shadow-[0_8px_24px_rgba(0,0,0,.35)]', className)} {...p} />
    </DropdownMenuPrimitive.Portal>
  )
}
export function DropdownMenuItem({ className, ...p }: React.ComponentProps<typeof DropdownMenuPrimitive.Item>) {
  return <DropdownMenuPrimitive.Item className={cn('flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 outline-none select-none data-[highlighted]:bg-hover', className)} {...p} />
}
