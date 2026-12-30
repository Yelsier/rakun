import type { createManagerOperationContracts } from "./manager-contract";
import type { RakunOperationManifestFromContracts } from "./types";

type ManagerOperationManifest = RakunOperationManifestFromContracts<
  ReturnType<typeof createManagerOperationContracts>
>;

export const managerOperationManifest = {
  "manager.transfers.capabilities": { kind: "query", method: "get", path: "/manager/transfers/capabilities" },
  "manager.transfers.request": { kind: "mutation", method: "post", path: "/manager/transfers/request" },
  "manager.transfers.list": { kind: "query", method: "post", path: "/manager/transfers/list" },
  "manager.transfers.get": { kind: "query", method: "post", path: "/manager/transfers/get" },
  "manager.transfers.accept": { kind: "mutation", method: "post", path: "/manager/transfers/accept" },
  "manager.transfers.cancel": { kind: "mutation", method: "post", path: "/manager/transfers/cancel" },
  "manager.transfers.decline": { kind: "mutation", method: "post", path: "/manager/transfers/decline" },
  "manager.tenant.routes.list": {
    kind: "query",
    method: "get",
    path: "/manager/tenant/routes/list",
  },
  "manager.tenant.routes.save": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/routes/save",
  },
  "manager.tenant.routes.delete": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/routes/delete",
  },
  "manager.spaces": {
    kind: "query",
    method: "get",
    path: "/manager/spaces",
  },
  "manager.tenants.list": {
    kind: "query",
    method: "get",
    path: "/manager/tenants/list",
  },
  "manager.tenants.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenants/create",
  },
  "manager.tenants.delete": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenants/delete",
  },
  "manager.tenants.ceiling.preview": {
    kind: "query",
    method: "post",
    path: "/manager/tenants/ceiling/preview",
  },
  "manager.tenants.ceiling.apply": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenants/ceiling/apply",
  },
  "manager.tenant.roles.list": {
    kind: "query",
    method: "get",
    path: "/manager/tenant/roles/list",
  },
  "manager.tenant.roles.save": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/roles/save",
  },
  "manager.tenant.roles.delete": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/roles/delete",
  },
  "manager.tenant.members.list": {
    kind: "query",
    method: "get",
    path: "/manager/tenant/members/list",
  },
  "manager.tenant.members.setRole": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/members/setRole",
  },
  "manager.tenant.members.revoke": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/members/revoke",
  },
  "manager.tenant.leave": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/leave",
  },
  "manager.tenant.invitations.list": {
    kind: "query",
    path: "/manager/tenant/invitations/list",
    method: "get",
  },
  "manager.tenant.invitations.inviteAccount": {
    kind: "mutation",
    path: "/manager/tenant/invitations/inviteAccount",
    method: "post",
  },
  "manager.tenant.invitations.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/invitations/create",
  },
  "manager.tenant.invitations.revoke": {
    kind: "mutation",
    method: "post",
    path: "/manager/tenant/invitations/revoke",
  },
  "manager.invitations.list": {
    kind: "query",
    method: "get",
    path: "/manager/invitations/list",
  },
  "manager.invitations.accept": {
    kind: "mutation",
    method: "post",
    path: "/manager/invitations/accept",
  },
  "manager.schedules.list": {
    kind: "query",
    method: "post",
    path: "/manager/schedules/list",
  },
  "manager.events.list": {
    kind: "query",
    method: "post",
    path: "/manager/events/list",
  },
  "manager.schedules.save": {
    kind: "mutation",
    method: "post",
    path: "/manager/schedules/save",
  },
  "manager.schedules.change": {
    kind: "mutation",
    method: "post",
    path: "/manager/schedules/change",
  },
  "manager.jobs.list": {
    kind: "query",
    method: "post",
    path: "/manager/jobs/list",
  },
  "manager.jobs.change": {
    kind: "mutation",
    method: "post",
    path: "/manager/jobs/change",
  },

  "manager.contentTypes": {
    kind: "query",
    method: "get",
    path: "/manager/contentTypes",
  },
  "manager.contentType": {
    kind: "query",
    method: "post",
    path: "/manager/contentType",
  },
  "manager.languages": {
    kind: "query",
    method: "get",
    path: "/manager/languages",
  },
  "manager.uiLocales": {
    kind: "query",
    method: "get",
    path: "/manager/uiLocales",
  },
  "manager.regenerateRoutes": {
    kind: "mutation",
    method: "post",
    path: "/manager/regenerateRoutes",
  },
  "manager.routes.previewSlugRedirects": {
    kind: "query",
    method: "post",
    path: "/manager/routes/previewSlugRedirects",
  },
  "manager.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/create",
  },
  "manager.duplicate": {
    kind: "mutation",
    method: "post",
    path: "/manager/duplicate",
  },
  "manager.update": {
    kind: "mutation",
    method: "post",
    path: "/manager/update",
  },
  "manager.delete": {
    kind: "mutation",
    method: "post",
    path: "/manager/delete",
  },
  "manager.trash": {
    kind: "mutation",
    method: "post",
    path: "/manager/trash",
  },
  "manager.get": {
    kind: "query",
    method: "post",
    path: "/manager/get",
  },
  "manager.contentCollaboration.sync": {
    kind: "query",
    method: "post",
    path: "/manager/contentCollaboration/sync",
  },
  "manager.contentCollaboration.save": {
    kind: "mutation",
    method: "post",
    path: "/manager/contentCollaboration/save",
  },
  "manager.contentCollaboration.discard": {
    kind: "mutation",
    method: "post",
    path: "/manager/contentCollaboration/discard",
  },
  "manager.templateCollaboration.sync": {
    kind: "query",
    method: "post",
    path: "/manager/templateCollaboration/sync",
  },
  "manager.templateCollaboration.save": {
    kind: "mutation",
    method: "post",
    path: "/manager/templateCollaboration/save",
  },
  "manager.templateCollaboration.discard": {
    kind: "mutation",
    method: "post",
    path: "/manager/templateCollaboration/discard",
  },
  "manager.template.get": {
    kind: "query",
    method: "post",
    path: "/manager/template/get",
  },
  "manager.template.update": {
    kind: "mutation",
    method: "post",
    path: "/manager/template/update",
  },
  "manager.list": {
    kind: "query",
    method: "post",
    path: "/manager/list",
  },
  "manager.favorites.list": {
    kind: "query",
    method: "post",
    path: "/manager/favorites/list",
  },
  "manager.favorites.toggle": {
    kind: "mutation",
    method: "post",
    path: "/manager/favorites/toggle",
  },
  "manager.notifications.list": {
    kind: "query",
    method: "post",
    path: "/manager/notifications/list",
  },
  "manager.notifications.markRead": {
    kind: "mutation",
    method: "post",
    path: "/manager/notifications/markRead",
  },
  "manager.reviewPolicies.list": {
    kind: "query",
    method: "get",
    path: "/manager/reviewPolicies/list",
  },
  "manager.reviewPolicies.upsert": {
    kind: "mutation",
    method: "post",
    path: "/manager/reviewPolicies/upsert",
  },
  "manager.reviewPolicies.delete": {
    kind: "mutation",
    method: "post",
    path: "/manager/reviewPolicies/delete",
  },
  "manager.reviews.get": {
    kind: "query",
    method: "post",
    path: "/manager/reviews/get",
  },
  "manager.reviews.candidates": {
    kind: "query",
    method: "post",
    path: "/manager/reviews/candidates",
  },
  "manager.reviews.request": {
    kind: "mutation",
    method: "post",
    path: "/manager/reviews/request",
  },
  "manager.reviews.decide": {
    kind: "mutation",
    method: "post",
    path: "/manager/reviews/decide",
  },
  "manager.reviews.cancel": {
    kind: "mutation",
    method: "post",
    path: "/manager/reviews/cancel",
  },
  "manager.routeLayout.get": {
    kind: "query",
    method: "post",
    path: "/manager/routeLayout/get",
  },
  "manager.routeLayout.setOverride": {
    kind: "mutation",
    method: "post",
    path: "/manager/routeLayout/setOverride",
  },
  "manager.contentVersions.list": {
    kind: "query",
    method: "post",
    path: "/manager/contentVersions/list",
  },
  "manager.contentVersions.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/contentVersions/create",
  },
  "manager.contentVersions.promote": {
    kind: "mutation",
    method: "post",
    path: "/manager/contentVersions/promote",
  },
  "manager.localeVariants.list": {
    kind: "query",
    method: "post",
    path: "/manager/localeVariants/list",
  },
  "manager.localeVariants.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/localeVariants/create",
  },
  "manager.localeVariants.assign": {
    kind: "mutation",
    method: "post",
    path: "/manager/localeVariants/assign",
  },
  "manager.localeVariants.unassign": {
    kind: "mutation",
    method: "post",
    path: "/manager/localeVariants/unassign",
  },
  "manager.localeVariants.setPrimary": {
    kind: "mutation",
    method: "post",
    path: "/manager/localeVariants/setPrimary",
  },
  "manager.localeVariants.trash": {
    kind: "mutation",
    method: "post",
    path: "/manager/localeVariants/trash",
  },
  "manager.localeVariants.restore": {
    kind: "mutation",
    method: "post",
    path: "/manager/localeVariants/restore",
  },
  "manager.users.mentions": {
    kind: "query",
    method: "get",
    path: "/manager/users/mentions",
  },
  "manager.comments.list": {
    kind: "query",
    method: "post",
    path: "/manager/comments/list",
  },
  "manager.comments.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/comments/create",
  },
  "manager.comments.toggleReaction": {
    kind: "mutation",
    method: "post",
    path: "/manager/comments/toggleReaction",
  },
  "manager.comments.markRead": {
    kind: "mutation",
    method: "post",
    path: "/manager/comments/markRead",
  },
  "manager.comments.unreadCount": {
    kind: "query",
    method: "post",
    path: "/manager/comments/unreadCount",
  },
  "manager.setDefaultLanguage": {
    kind: "mutation",
    method: "post",
    path: "/manager/setDefaultLanguage",
  },
  "manager.permissions": {
    kind: "query",
    method: "get",
    path: "/manager/permissions",
  },
  "manager.logs.list": {
    kind: "query",
    method: "post",
    path: "/manager/logs/list",
  },
  "manager.logs.cleanup": {
    kind: "mutation",
    method: "post",
    path: "/manager/logs/cleanup",
  },
  "manager.memoryProfiler.status": {
    kind: "query",
    method: "get",
    path: "/manager/memoryProfiler/status",
  },
  "manager.memoryProfiler.list": {
    kind: "query",
    method: "get",
    path: "/manager/memoryProfiler/list",
  },
  "manager.memoryProfiler.get": {
    kind: "query",
    method: "post",
    path: "/manager/memoryProfiler/get",
  },
  "manager.memoryProfiler.start": {
    kind: "mutation",
    method: "post",
    path: "/manager/memoryProfiler/start",
  },
  "manager.memoryProfiler.stop": {
    kind: "mutation",
    method: "post",
    path: "/manager/memoryProfiler/stop",
  },
  "manager.memoryProfiler.delete": {
    kind: "mutation",
    method: "post",
    path: "/manager/memoryProfiler/delete",
  },
  "manager.backups.list": {
    kind: "query",
    method: "get",
    path: "/manager/backups/list",
  },
  "manager.backups.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/backups/create",
  },
  "manager.backups.restore": {
    kind: "mutation",
    method: "post",
    path: "/manager/backups/restore",
  },
  "manager.migrations.list": {
    kind: "query",
    method: "get",
    path: "/manager/migrations/list",
  },
  "manager.versions.list": {
    kind: "query",
    method: "post",
    path: "/manager/versions/list",
  },
  "manager.versions.get": {
    kind: "query",
    method: "post",
    path: "/manager/versions/get",
  },
  "manager.versions.restore": {
    kind: "mutation",
    method: "post",
    path: "/manager/versions/restore",
  },
  "manager.translateDocument": {
    kind: "mutation",
    method: "post",
    path: "/manager/translateDocument",
  },
  "manager.preview.create": {
    kind: "mutation",
    method: "post",
    path: "/manager/preview/create",
  },
  "manager.apiOperations": {
    kind: "query",
    method: "get",
    path: "/manager/apiOperations",
  },
  "manager.media.prepareUpload": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/prepareUpload",
  },
  "manager.media.finalizeUpload": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/finalizeUpload",
  },
  "manager.media.reimport": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/reimport",
  },
  "manager.media.generatePoster": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/generatePoster",
  },
  "manager.media.replace": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/replace",
  },
  "manager.media.getUrl": {
    kind: "query",
    method: "post",
    path: "/manager/media/getUrl",
  },
  "manager.media.createFolder": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/createFolder",
  },
  "manager.media.listFolders": {
    kind: "query",
    method: "post",
    path: "/manager/media/listFolders",
  },
  "manager.media.deleteFolder": {
    kind: "mutation",
    method: "post",
    path: "/manager/media/deleteFolder",
  },
  "manager.literals.list": {
    kind: "query",
    method: "post",
    path: "/manager/literals/list",
  },
  "manager.literals.upsert": {
    kind: "mutation",
    method: "post",
    path: "/manager/literals/upsert",
  },
  "manager.auth.updatePassword": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/updatePassword",
  },
  "manager.auth.password.requestReset": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/password/requestReset",
  },
  "manager.auth.password.reset": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/password/reset",
  },
  "manager.auth.login": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/login",
  },
  "manager.auth.external.start": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/external/start",
  },
  "manager.auth.external.complete": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/external/complete",
  },
  "manager.auth.ipBlocks.list": {
    kind: "query",
    method: "get",
    path: "/manager/auth/ipBlocks/list",
  },
  "manager.auth.ipBlocks.unblock": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/ipBlocks/unblock",
  },
  "manager.auth.logout": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/logout",
  },
  "manager.auth.getSession": {
    kind: "query",
    method: "get",
    path: "/manager/auth/getSession",
  },
  "manager.auth.accountInfo": {
    kind: "query",
    method: "get",
    path: "/manager/auth/accountInfo",
  },
  "manager.auth.updateAccount": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/updateAccount",
  },
  "manager.auth.updateTutorialPreferences": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/updateTutorialPreferences",
  },
  "manager.auth.markTourSeen": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/markTourSeen",
  },
  "manager.auth.deleteSession": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/deleteSession",
  },
  "manager.auth.totp.enroll": {
    kind: "query",
    method: "get",
    path: "/manager/auth/totp/enroll",
  },
  "manager.auth.totp.confirm": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/totp/confirm",
  },
  "manager.auth.totp.verify": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/totp/verify",
  },
  "manager.auth.mfa.verifyRecoveryCode": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/mfa/verifyRecoveryCode",
  },
  "manager.auth.mfa.regenerateRecoveryCodes": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/mfa/regenerateRecoveryCodes",
  },
  "manager.auth.webauthn.register.options": {
    kind: "query",
    method: "post",
    path: "/manager/auth/webauthn/register/options",
  },
  "manager.auth.webauthn.register.verify": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/webauthn/register/verify",
  },
  "manager.auth.webauthn.auth.options": {
    kind: "query",
    method: "post",
    path: "/manager/auth/webauthn/auth/options",
  },
  "manager.auth.webauthn.auth.verify": {
    kind: "mutation",
    method: "post",
    path: "/manager/auth/webauthn/auth/verify",
  },
} satisfies ManagerOperationManifest;
