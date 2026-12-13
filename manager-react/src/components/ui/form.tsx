'use client'

import * as React from 'react'
import { type Label as LabelPrimitive, Slot as SlotPrimitive } from 'radix-ui'
import {
  Controller,
  FormProvider,
  useFormContext,
  useFormState,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form'

import { cn } from '@/lib/utils'
import { Label } from '@/components/ui/label'

const Form = FormProvider

type FormFieldContextValue<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> = {
  name: TName
}

const FormFieldContext = React.createContext<FormFieldContextValue>({} as FormFieldContextValue)

const FormField = <
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>({
  ...props
}: ControllerProps<TFieldValues, TName>) => {
  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  )
}

const useFormField = () => {
  const fieldContext = React.useContext(FormFieldContext)
  const itemContext = React.useContext(FormItemContext)
  const { getFieldState } = useFormContext()
  const formState = useFormState({ name: fieldContext.name })
  const fieldState = getFieldState(fieldContext.name, formState)

  if (!fieldContext) {
    throw new Error('useFormField should be used within <FormField>')
  }

  const { id, descriptionMounted, messageMounted, setDescriptionMounted, setMessageMounted } =
    itemContext

  return {
    id,
    name: fieldContext.name,
    descriptionMounted,
    messageMounted,
    setDescriptionMounted,
    setMessageMounted,
    formItemId: `${id}-form-item`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    ...fieldState,
  }
}

type FormItemContextValue = {
  id: string
  descriptionMounted: boolean
  messageMounted: boolean
  setDescriptionMounted: React.Dispatch<React.SetStateAction<boolean>>
  setMessageMounted: React.Dispatch<React.SetStateAction<boolean>>
}

const FormItemContext = React.createContext<FormItemContextValue>({} as FormItemContextValue)

function FormItem({ className, ...props }: React.ComponentProps<'div'>) {
  const id = React.useId()
  const [descriptionMounted, setDescriptionMounted] = React.useState(false)
  const [messageMounted, setMessageMounted] = React.useState(false)

  return (
    <FormItemContext.Provider
      value={{ id, descriptionMounted, messageMounted, setDescriptionMounted, setMessageMounted }}
    >
      <div data-slot="form-item" className={cn('grid gap-2', className)} {...props} />
    </FormItemContext.Provider>
  )
}

function FormLabel({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  const { error, formItemId } = useFormField()

  return (
    <Label
      data-slot="form-label"
      data-error={!!error}
      className={cn('data-[error=true]:text-destructive', className)}
      htmlFor={formItemId}
      {...props}
    />
  )
}

function FormControl({ ...props }: React.ComponentProps<typeof SlotPrimitive.Slot>) {
  const {
    error,
    formItemId,
    formDescriptionId,
    formMessageId,
    descriptionMounted,
    messageMounted,
  } = useFormField()

  return (
    <SlotPrimitive.Slot
      data-slot="form-control"
      id={formItemId}
      aria-describedby={
        [descriptionMounted && formDescriptionId, messageMounted && formMessageId]
          .filter(Boolean)
          .join(' ') || undefined
      }
      aria-invalid={!!error}
      {...props}
    />
  )
}

function FormDescription({ className, ...props }: React.ComponentProps<'p'>) {
  const { formDescriptionId, setDescriptionMounted } = useFormField()
  React.useEffect(() => {
    setDescriptionMounted(true)
    return () => setDescriptionMounted(false)
  }, [setDescriptionMounted])

  return (
    <p
      data-slot="form-description"
      id={formDescriptionId}
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

function FormMessage({ className, ...props }: React.ComponentProps<'p'>) {
  const { error, formMessageId, setMessageMounted } = useFormField()
  const body = error ? String(error?.message ?? '') : props.children

  React.useEffect(() => {
    setMessageMounted(Boolean(body))
    return () => setMessageMounted(false)
  }, [body, setMessageMounted])

  if (!body) {
    return null
  }

  return (
    <p
      data-slot="form-message"
      id={formMessageId}
      className={cn('text-destructive text-sm', className)}
      {...props}
    >
      {body}
    </p>
  )
}

export {
  useFormField,
  Form,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
  FormField,
}
