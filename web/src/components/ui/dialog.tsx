// shadcn Dialog (copied source, ours to change), on @radix-ui/react-dialog: focus trap, Esc, click outside.
import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/lib/cn'

export const Dialog = DialogPrimitive.Root
export const DialogTitle = ({ className, ...p }: React.ComponentProps<typeof DialogPrimitive.Title>) =>
  <DialogPrimitive.Title className={cn('m-0 mb-1 text-title font-semibold text-fg', className)} {...p} />
export const DialogDescription = ({ className, ...p }: React.ComponentProps<typeof DialogPrimitive.Description>) =>
  <DialogPrimitive.Description className={cn('m-0 mb-3 text-body text-mute', className)} {...p} />

export function DialogContent({ className, children, ...p }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-60 bg-black/45" />
      <DialogPrimitive.Content
        className={cn('fixed top-1/2 left-1/2 z-60 max-h-[calc(100vh-32px)] w-[min(520px,calc(100%-32px))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-md border border-line bg-panel px-5 pt-4.5 pb-4 shadow-[0_12px_40px_rgba(0,0,0,.45)] outline-none', className)}
        {...p}>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}
