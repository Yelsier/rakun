import { ManagerUserSchema } from "../internal-content-types";
import { throwAppError } from "../lib/errors";
import { Logger } from "../lib/Logger";
import { getUser } from "./utils/getUser";

export type CookieOptions = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none";
  path?: string;
  maxAge?: number;
  domain?: string;
};

export type RakunRequestContext = {
  /** Internal audit identity shared by scoped request contexts. */
  auditContext?: RakunRequestContext;
  tenantId?: string;
  req?: {
    headers?: Record<string, string | string[] | undefined>;
    cookies?: Record<string, string>;
    ip?: string;
  };
  res?: {
    setHeader: (name: string, value: string | string[]) => void;
    cookie?: (name: string, value: string, options?: CookieOptions) => void;
  };
  user?: ManagerUserSchema | null;
  getUser: () => ManagerUserSchema;
};

export type RakunRequestContextInput = {
  tenantId?: string;
  headers?: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string>;
  ip?: string;
  res: {
    setHeader: (name: string, value: string | string[]) => void;
    cookie?: (name: string, value: string, options?: CookieOptions) => void;
  };
};

export const createRequestContext = async (
  input: RakunRequestContextInput,
): Promise<RakunRequestContext> => {
  const ctx: RakunRequestContext = {
    tenantId: input.tenantId,
    req: {
      headers: input.headers,
      cookies: input.cookies ?? {},
      ip: input.ip,
    },
    res: input.res,
    getUser() {
      return {} as ManagerUserSchema;
    },
  };

  const user = await getUser(ctx);
  let userResolvedTraceAdded = false;

  return {
    ...ctx,
    user,
    getUser() {
      if (!user) {
        throwAppError("AUTH_REQUIRED");
      }

      if (!userResolvedTraceAdded) {
        Logger.addTrace("getUser: user resolved", { userId: user._id });
        userResolvedTraceAdded = true;
      }

      return user;
    },
  };
};
