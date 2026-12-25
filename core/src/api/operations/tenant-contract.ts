import { z } from 'zod'
import { defineOperationContract } from './types'
import * as s from '../../schemas/manager/tenants'

export const tenantOperationContracts = () => ({
  'manager.spaces': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'get',
    output: s.spacesOutput,
  }),
  'manager.tenants.list': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'get',
    output: z.array(s.tenantSummary),
  }),
  'manager.tenants.create': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.createTenantInput,
    output: s.tenantSummary,
  }),
  'manager.tenants.delete': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: z.object({ tenantId: s.tenantId }),
    output: s.tenantOk,
  }),
  'manager.tenants.ceiling.preview': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'post',
    input: s.changeCeilingInput,
    output: s.ceilingImpact,
  }),
  'manager.tenants.ceiling.apply': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.applyCeilingInput,
    output: s.ceilingImpact,
  }),
  'manager.tenant.roles.list': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'get',
    output: z.array(s.tenantRole),
  }),
  'manager.tenant.roles.save': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.saveTenantRoleInput,
    output: s.tenantRole,
  }),
  'manager.tenant.roles.delete': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.tenantRecordIdInput,
    output: s.tenantOk,
  }),
  'manager.tenant.members.list': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'get',
    output: z.array(s.tenantMember),
  }),
  'manager.tenant.members.setRole': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.inviteTenantMemberInput,
    output: s.tenantOk,
  }),
  'manager.tenant.members.revoke': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: z.object({ userId: s.tenantId }),
    output: s.tenantOk,
  }),
  'manager.tenant.leave': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    output: s.tenantOk,
  }),
  'manager.tenant.invitations.create': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.inviteTenantMemberInput,
    output: s.tenantInvitation,
  }),
  'manager.tenant.invitations.revoke': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.tenantRecordIdInput,
    output: s.tenantOk,
  }),
  'manager.invitations.list': defineOperationContract({
    access: 'auth',
    kind: 'query',
    method: 'get',
    output: z.array(s.tenantInvitation),
  }),
  'manager.invitations.accept': defineOperationContract({
    access: 'auth',
    kind: 'mutation',
    method: 'post',
    input: s.tenantRecordIdInput,
    output: s.tenantOk,
  }),
})
