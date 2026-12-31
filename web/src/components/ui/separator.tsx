// shadcn Separator (copied source, without Radix: a plain rule is all the board needs).
import * as React from 'react'
import { cn } from '@/lib/cn'

export function Separator({ className, vertical, ...props }: React.ComponentProps<'div'> & { vertical?: boolean }) {
  return <div role="separator" className={cn('shrink-0 bg-line', vertical ? 'h-full w-px' : 'h-px w-full', className)} {...props} />
}
