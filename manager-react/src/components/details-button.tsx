import { Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function DetailsButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon" onClick={onClick}>
      <Eye aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </Button>
  )
}
