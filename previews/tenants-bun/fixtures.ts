import { ObjectId } from 'mongodb'

// Stable identities let the seed update only its own fixtures.
export const seedId = (index: number) =>
  new ObjectId(`74656e616e747300${index.toString(16).padStart(8, '0')}`)

export const accounts = {
  admin: { id: seedId(20), email: 'admin@example.com', name: 'Global administrator' },
  ana: { id: seedId(21), email: 'ana@example.com', name: 'Ana · Acme editor / Beta reader' },
  bruno: { id: seedId(22), email: 'bruno@example.com', name: 'Bruno · Beta editor' },
  guest: { id: seedId(23), email: 'guest@example.com', name: 'Guest · Pending invitation' },
  operator: { id: seedId(24), email: 'operator@example.com', name: 'Cross-tenant operator' },
}
