import type { ManagerUserSchema } from '../internal-content-types/ManagerUser'

// Browser-safe bridge. The server registers its async request context without
// making the public permission helpers depend on Node or the database.
let resolveUser: (() => ManagerUserSchema | undefined) | undefined
let resolveSpace: (() => string | undefined) | undefined
export const setPermissionContextResolver = (
  resolver: () => ManagerUserSchema | undefined,
  space?: () => string | undefined
) => {
  resolveUser = resolver
  resolveSpace = space
}
export const getPermissionContextSpaceId = () => resolveSpace?.()
export const getPermissionContextUser = () => resolveUser?.()
