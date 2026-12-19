import { getPlatform } from '../platform'
import { getCommandScope } from './context'

export const publishCommandTopic = (topic: string): void => {
  const scope = getCommandScope()
  if (scope) scope.topics.add(topic)
  else getPlatform().realtime.publish(topic)
}
