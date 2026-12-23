import type { EventService } from './service'

let service: EventService | undefined
export const setEventService = (value: EventService | undefined): void => {
  service = value
}
export const hasEventService = (): boolean => Boolean(service)
export const getEventService = (): EventService => {
  if (!service) throw new Error('Rakun events are not initialized')
  return service
}

export * from './definitions'
export * from './service'
export * from './types'
export type {
  TaskSchedule,
  ScheduleTrigger,
  ScheduleTiming,
  ScheduleState,
  ScheduleOptions,
  ScheduleQuery,
} from './schedules'
export { nextScheduleInstant, scheduleOccurrenceId } from './schedules'
