import type { ClientSession } from 'mongodb'

/** Internal driver context, never part of the portable DBService API. */
export type MongoOperationContext = {
  session?: ClientSession
}
