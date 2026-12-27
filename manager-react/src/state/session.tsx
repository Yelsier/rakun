"use client";

import type {
  EncodedContentType,
  ManagerUserSchema,
  Permission,
} from "@rakun-kit/core/client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { StoreApi } from "zustand";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import {
  isManagerOwner,
  hasAnyManagerPermissionIfDefined,
  hasManagerPermissions,
  hasManagerPermissionsIfDefined,
} from "./permissions";

type SessionState = {
  user: ManagerUserSchema;
  tenantId?: string;
  owns: (document: { owner?: unknown; tenantId?: unknown }) => boolean;
  setUser: (user: ManagerUserSchema) => void;
  hasPermissions: (permissions: Permission[]) => boolean;
  hasAnyPermission: (permissions: Permission[]) => boolean;
  hasPermissionsIfDefined: (permissions: Permission[]) => boolean;
  hasAnyPermissionIfDefined: (permissions: Permission[]) => boolean;
};

const SessionStoreContext = createContext<StoreApi<SessionState> | null>(null);

export function createSessionStore(initialUser: ManagerUserSchema) {
  return createSessionStoreWithContentTypes(initialUser, []);
}

export function createSessionStoreWithContentTypes(
  initialUser: ManagerUserSchema,
  contentTypes: EncodedContentType[],
  tenantId?: string,
) {
  return createStore<SessionState>((set, get) => ({
    user: initialUser,
    tenantId,
    owns: (document) => isManagerOwner(document, get().user._id, tenantId),
    setUser: (user) => set({ user: tenantId ? { ...user, role: get().user.role } : user }),
    hasPermissions: (permissions) => {
      const { user } = get();
      return hasManagerPermissions(user, permissions, contentTypes);
    },
    hasAnyPermission: (permissions) => {
      const { user } = get();
      return permissions.some((permission) =>
        hasManagerPermissions(user, [permission], contentTypes),
      );
    },
    hasPermissionsIfDefined: (permissions) => {
      const { user } = get();
      return hasManagerPermissionsIfDefined(user, permissions, contentTypes);
    },
    hasAnyPermissionIfDefined: (permissions) => {
      const { user } = get();
      return hasAnyManagerPermissionIfDefined(user, permissions, contentTypes);
    },
  }));
}

export type SessionProviderProps = {
  initialUser: ManagerUserSchema;
  contentTypes?: EncodedContentType[];
  tenantId?: string;
  children: ReactNode;
};

export function SessionProvider({
  initialUser,
  contentTypes = [],
  tenantId,
  children,
}: SessionProviderProps) {
  const store = useMemo(
    () => createSessionStoreWithContentTypes(initialUser, contentTypes, tenantId),
    [contentTypes, initialUser, tenantId],
  );

  return (
    <SessionStoreContext.Provider value={store}>
      {children}
    </SessionStoreContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionStoreContext);

  if (!ctx) {
    throw new Error("useSession must be used within <SessionProvider>.");
  }

  return useStore(ctx);
}
