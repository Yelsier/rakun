import type { DBService, DBTransaction } from '../src'
import { ContentType, DbErrorTransaction, f } from '../src'

const Article = new ContentType({ name: 'TransactionTypeTest', fields: { title: f.string() } })
declare const db: DBService

const result: Promise<string> = db.transaction(async (tx) => {
  const article = await tx.create(Article, { _type: Article.name, title: 'typed' })
  const title: string = (await tx.get(Article, article._id)).title
  // @ts-expect-error Raw driver handles are not part of portable transactions.
  tx.rawDB
  // @ts-expect-error Backup operations are not transactional ORM operations.
  tx.backups
  // @ts-expect-error Migrations cannot run inside a transaction callback.
  tx.migrations
  // @ts-expect-error Nested transactions are not exposed by the callback handle.
  tx.transaction
  // @ts-expect-error The content type still checks its input.
  await tx.update(Article, article._id, { title: 42 })
  return title
})
void result

const portable = async (tx: DBTransaction): Promise<string[]> =>
  (await tx.getAll(Article)).map((article) => article.title)
void db.transaction(portable)
const error = new DbErrorTransaction('unsupported', 'Transactions are unavailable')
const status: number = error.status
void status
