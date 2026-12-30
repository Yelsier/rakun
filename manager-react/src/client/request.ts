import type {
  ManagerOperationInput,
  ManagerOperationName,
  ManagerOperationOutput,
} from "./operations";

export type ManagerRequestOptions = {
  signal?: AbortSignal;
  /** Organization context; null explicitly selects Personal. */
  tenantId?: string | null;
  headers?: HeadersInit;
};

export type ManagerGenericOperationMeta = {
  path: string;
  method: "get" | "post";
};

export type ManagerRequestArgs<TName extends ManagerOperationName> =
  undefined extends ManagerOperationInput<TName>
    ? [
        name: TName,
        input?: ManagerOperationInput<TName>,
        options?: ManagerRequestOptions,
      ]
    : [
        name: TName,
        input: ManagerOperationInput<TName>,
        options?: ManagerRequestOptions,
      ];

export type ManagerRequestFn = <TName extends ManagerOperationName>(
  ...args: ManagerRequestArgs<TName>
) => Promise<ManagerOperationOutput<TName>>;

export type ManagerGenericRequestFn = (
  name: string,
  input: unknown,
  meta: ManagerGenericOperationMeta,
  options?: ManagerRequestOptions,
) => Promise<unknown>;

export type ManagerClient = {
  /** Cache identity for clients bound to a space. */
  scope?: string;
  request: ManagerRequestFn;
  requestOperation?: ManagerGenericRequestFn;
};

export const createManagerClient = (
  request: ManagerRequestFn,
  requestOperation?: ManagerGenericRequestFn,
): ManagerClient => ({
  request,
  requestOperation,
});

export const normalizeManagerRequestArgs = <TName extends ManagerOperationName>(
  args: ManagerRequestArgs<TName>,
) => {
  const [name, input, options] = args as [
    TName,
    ManagerOperationInput<TName> | undefined,
    ManagerRequestOptions | undefined,
  ];

  return {
    name,
    input,
    options,
  };
};

/** Bind every operation, including custom transports, to an immutable space. */
export const createSpaceManagerClient = (
  client: ManagerClient,
  tenantId?: string,
  signal?: AbortSignal,
): ManagerClient => {
  const scopedOptions = (options?: ManagerRequestOptions): ManagerRequestOptions => {
    const headers = new Headers(options?.headers)
    headers.delete('x-rakun-tenant')
    if (tenantId) headers.set('x-rakun-tenant', tenantId)
    return {
      ...options,
      tenantId: tenantId ?? null,
      headers,
      signal: signal && options?.signal
        ? AbortSignal.any([signal, options.signal])
        : signal ?? options?.signal,
    }
  }
  return {
    scope: tenantId ?? 'personal',
    request: (async (...args) => {
      const { name, input, options } = normalizeManagerRequestArgs(args)
      const next = scopedOptions(options)
      next.signal?.throwIfAborted()
      return client.request(...([name, input, next] as ManagerRequestArgs<typeof name>))
    }) as ManagerRequestFn,
    requestOperation: client.requestOperation
      ? (name, input, meta, options) => {
          const next = scopedOptions(options)
          next.signal?.throwIfAborted()
          return client.requestOperation!(name, input, meta, next)
        }
      : undefined,
  }
}
