import z from 'zod'

export const updatePublicationInput = z.object({
  routeKey: z.string().optional(),
  languageCodes: z.array(z.string()).optional(),
})

export const updateInput = z.object({
  contentType: z.string(),
  id: z.string(),
  data: z.any(),
  createPermanentRedirects: z.boolean().optional(),
  scheduleDecision: z.enum(['keep', 'cancel']).optional(),
  publish: updatePublicationInput.optional(),
})

export type UpdateInput = z.infer<typeof updateInput>
