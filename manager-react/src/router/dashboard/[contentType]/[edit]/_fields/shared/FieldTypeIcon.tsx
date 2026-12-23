import type { EncodedFieldUnknown, FieldUIType } from '@rakun-kit/core/client'
import {
  AlignLeft,
  CalendarDays,
  CalendarClock,
  ChevronDown,
  Clock,
  File,
  Fingerprint,
  Hash,
  Heading,
  Image,
  Link2,
  List,
  ListChecks,
  ListTree,
  LockKeyhole,
  Mail,
  Menu,
  Route,
  TextQuote,
  ToggleLeft,
  Type,
  Video,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const fieldIcons: Record<FieldUIType, LucideIcon> = {
  Text: Type,
  Textarea: AlignLeft,
  RichText: TextQuote,
  Email: Mail,
  Slug: Link2,
  Password: LockKeyhole,
  Id: Fingerprint,
  Url: Link2,
  Number: Hash,
  Boolean: ToggleLeft,
  Date: CalendarDays,
  DateTime: CalendarClock,
  Time: Clock,
  Select: ChevronDown,
  MultiSelect: ListChecks,
  ContentType: Link2,
  ContentTypeSelect: Link2,
  ContentTypeMultiSelect: Link2,
  SelfRelation: Link2,
  List: List,
  Iterator: ListTree,
  SimpleList: List,
  Link: Link2,
  Title: Heading,
  Menu: Menu,
  File: File,
  Breadcrums: Route,
}

export const FieldTypeIcon = ({ field }: { field: EncodedFieldUnknown }) => {
  const mediaType = 'mediaType' in field ? field.mediaType : undefined
  const Icon =
    field.config.type === 'File' && mediaType === 'Image'
      ? Image
      : field.config.type === 'File' && mediaType === 'Video'
        ? Video
        : fieldIcons[field.config.ui] ?? Type

  return <Icon aria-hidden="true" className="mr-1 size-3.5 shrink-0 text-muted-foreground" />
}
