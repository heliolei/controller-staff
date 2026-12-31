// shadcn Card (copied source): panel surface, one radius, the theme's card shadow.
import * as React from 'react'
import { cn } from '@/lib/cn'

export function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card" className={cn('overflow-hidden rounded-md border border-line bg-linear-to-b from-panel2 to-panel text-fg shadow-card', className)} {...props} />
}
export function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('border-b border-line border-t-3 border-t-acc bg-fg/3 px-4 py-3', className)} {...props} />
}
export function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-title" className={cn('text-title font-semibold tracking-tight', className)} {...props} />
}
export function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('py-1.5', className)} {...props} />
}
