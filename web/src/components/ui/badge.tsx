// shadcn Badge (copied source): the board's pills (counts, states, tags).
import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/cn'

const badgeVariants = cva('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-px text-meta font-medium', {
  variants: {
    variant: {
      soft: 'bg-fg/6 text-mute',
      outline: 'border border-line text-mute',
      wait: 'bg-acc/14 text-acc',
      ask: 'bg-ask/14 text-ask',
    },
  },
  defaultVariants: { variant: 'soft' },
})

export function Badge({ className, variant, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}
