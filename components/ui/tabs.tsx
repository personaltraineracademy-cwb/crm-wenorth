'use client'

import * as React from 'react'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from '@/lib/utils'

const Tabs = TabsPrimitive.Root

function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'inline-flex h-10 items-center gap-1 rounded-[10px] border border-slate/10 bg-ebony p-1 text-slate',
        className
      )}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        'relative inline-flex h-8 items-center justify-center whitespace-nowrap rounded-[8px] px-3 text-sm font-medium transition-all duration-200 ease-out outline-none hover:text-geyser focus-visible:ring-2 focus-visible:ring-brand-light disabled:pointer-events-none disabled:opacity-60 data-[disabled]:pointer-events-none data-[disabled]:opacity-60 data-[active]:bg-bunker data-[active]:text-[rgb(var(--pf-heading))] data-[active]:shadow-none data-[active]:after:absolute data-[active]:after:bottom-0 data-[active]:after:h-0.5 data-[active]:after:w-4 data-[active]:after:rounded-full data-[active]:after:bg-brand-light',
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn('mt-6 outline-none focus-visible:ring-2 focus-visible:ring-brand-light', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
