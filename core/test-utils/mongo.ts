/** Keep integration tests on dedicated databases, including when overriding the host. */
export const mongoTestUri = (database: string): string => {
  if (!/^cms_test(?:_|$)/.test(database)) {
    throw new Error('Integration tests require a cms_test database name')
  }
  const base = process.env.RAKUN_TEST_MONGO_URI ?? 'mongodb://localhost:27017'
  const match = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?(\?.*)?$/.exec(base)
  if (!match) throw new Error('Invalid RAKUN_TEST_MONGO_URI')
  return `${match[1]}/${database}${match[2] ?? ''}`
}
