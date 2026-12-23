import type { VisualModuleGroup, VisualModuleItem } from './visual-editor-store'

/** Translate rendered array positions to the stable identities used by field editors. */
export const resolvePreviewFieldSelection = (
  groups: VisualModuleGroup[],
  item: VisualModuleItem,
  fieldPath: string,
  fieldRoot?: string
) => {
  let moduleId = item.id
  let fieldId = fieldRoot ?? (item.fieldName ? `${item.id}.${item.fieldName}` : item.id)

  for (const segment of fieldPath.split('.')) {
    if (/^\d+$/.test(segment)) {
      const group = groups.find((group) => group.id === fieldId)
      const child = group?.items.filter((item) => !item.hidden && !item.templateAlias)[
        Number(segment)
      ]
      if (!child) break
      moduleId = child.id
      fieldId = child.fieldName ? `${child.id}.${child.fieldName}` : child.id
    } else {
      fieldId += `.${segment}`
    }
  }

  return { moduleId, fieldId }
}

let previewFieldRequest = 0
const labelHighlightTimers = new WeakMap<HTMLElement, number>()
const editableControlSelector =
  'input:not([type=hidden]):not(:disabled), textarea:not(:disabled), [contenteditable=true], [role=combobox]'

/** Wait for the selected portal (or an independently loaded shared editor) to appear. */
export const revealPreviewField = (fieldIds: string[], scopeSelector: string) => {
  const request = ++previewFieldRequest
  let attempts = 0
  const reveal = () => {
    if (request !== previewFieldRequest) return
    const scope = document.querySelector<HTMLElement>(scopeSelector)
    const candidates = Array.from(
      scope?.querySelectorAll<HTMLElement>(
        '[data-rakun-manager-field-id], [data-rakun-collaboration-field-id]'
      ) ?? []
    )
    const target = fieldIds
      .flatMap((id) =>
        candidates.filter((element) => {
          const field =
            element.dataset.rakunManagerFieldId ?? element.dataset.rakunCollaborationFieldId
          return field === id || (field && id.startsWith(`${field}.`))
        })
      )
      .filter((element) => {
        let hidden = element.closest<HTMLElement>('[hidden]')
        while (hidden) {
          if (hidden.dataset.slot !== 'collapsible-content') return false
          hidden = hidden.parentElement?.closest<HTMLElement>('[hidden]') ?? null
        }
        return true
      })
      .sort((a, b) => {
        const id = (element: HTMLElement) =>
          element.dataset.rakunManagerFieldId ?? element.dataset.rakunCollaborationFieldId ?? ''
        return id(b).length - id(a).length
      })[0]
    for (
      let parent = target?.parentElement;
      parent && parent !== scope;
      parent = parent.parentElement
    ) {
      if (parent.matches('[data-slot=collapsible][data-state=closed]')) {
        parent.querySelector<HTMLElement>('[data-slot=collapsible-trigger]')?.click()
      }
    }
    // FieldWrapper uses display:contents; its controls or children own the box.
    const box = target?.getClientRects().length
      ? target
      : (target?.querySelector<HTMLElement>(editableControlSelector) ??
        target?.querySelector<HTMLElement>('button:not(:disabled)'))
    if (!box || !box.getClientRects().length) {
      if (++attempts < 120) window.requestAnimationFrame(reveal)
      return
    }
    const scroll = box.closest<HTMLElement>('[data-rakun-manager-edit-scroll-area]')
    if (scroll) {
      scroll.scrollTo({
        top:
          scroll.scrollTop +
          box.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top -
          (scroll.clientHeight - box.getBoundingClientRect().height) / 2,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
    const control = box.matches('input, textarea, [contenteditable=true], [role=combobox], button')
      ? box
      : (box.querySelector<HTMLElement>(editableControlSelector) ??
        box.querySelector<HTMLElement>('button:not(:disabled)'))
    if (!control?.closest('[inert]')) control?.focus({ preventScroll: true })
    const field = target?.closest<HTMLElement>('[data-rakun-manager-field-id]')
    const labelId = `${field?.dataset.rakunManagerFieldId}-label`
    const label = Array.from(field?.querySelectorAll<HTMLElement>('[id]') ?? []).find(
      (element) => element.id === labelId
    )
    if (label) {
      window.clearTimeout(labelHighlightTimers.get(label))
      label.classList.add('rakun-manager-preview-field-label-selected')
      labelHighlightTimers.set(
        label,
        window.setTimeout(() => {
          label.classList.remove('rakun-manager-preview-field-label-selected')
          labelHighlightTimers.delete(label)
        }, 2200)
      )
    }
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(reveal))
}
