'use client'

import { createContext } from 'react'

import type { FieldValue } from '../shared'
import type { ListFieldValueItem } from '@rakun-kit/core/client'

export const TemplateModulesContext = createContext<
  | {
      fieldId: string
      modules: ListFieldValueItem<FieldValue>[]
    }
  | undefined
>(undefined)

export const TemplateOrderContext = createContext<
  | {
      order: string[]
      onOrderChange: (order: string[], modules: ListFieldValueItem<FieldValue>[]) => void
    }
  | undefined
>(undefined)
