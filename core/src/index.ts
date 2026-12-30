import { assertTenantsCanDisable } from './tenants/persistence'
import { runOwnershipMigration } from './orm/ownershipMigration'
import { builtinEvents } from './commands/events'
import { builtinSubscriptions } from './commands/subscriptions'
import { builtinTasks } from './events/builtinTasks'
import {
  registerInternalContentType,
  registerContentType,
  clearExternalContentTypes,
} from "./lib/Registry";
import { closeLogger, createLogger, Logger } from "./lib/Logger";
import * as internalContentTypes from "./internal-content-types";
import { applyManagerRoleHooks } from "./internal-content-types/ManagerRoleHooks";
import { applyManagerUserHooks } from "./internal-content-types/ManagerUserHooks";
import { syncAdminRole } from "./internal-content-types/syncAdminRole";
import { syncConfiguredRoutes } from "./api/utils/routes/syncConfiguredRoutes";
import { closeDatabase, createMongoConnection, getMongoService } from "./orm";
import { runMigrations } from "./orm/migrations";
import {
  createMediaService,
  getMediaService,
  resetMediaService,
} from "./media";
import { createMailService, getMailService, resetMailService } from "./mail";
import {
  createEventLogService,
  createMongoEventLogAdapter,
  getEventLogService,
  resetEventLogService,
} from "./eventLog";
import {
  createTranslationService,
  getTranslationService,
  hasTranslationService,
  resetTranslationService,
} from "./translation";
import { resolvePlatform, setPlatform } from "./platform";
import {
  closeCollaborationService,
  createCollaborationService,
} from "./collaboration";
import {
  createMemoryProfilerConnection,
  resetMemoryProfilerService,
} from "./memoryProfiler";
import { clearAuthRateLimits } from "./api/utils/authRateLimit";
import { Fields } from "./lib/fields";
import {
  getRakunBootstrapOptions,
  hasRakunBootstrapped,
  setRakunBootstrapOptions,
  type RakunBootstrapOptions,
  type ResolvedRakunBootstrapOptions,
} from "./bootstrapState";
import { setLiteralCatalog } from "./literals/definitions";
import {
  createEventService,
  getEventService,
  hasEventService,
  setEventService,
  validateEventRegistry,
} from "./events";
import { createEventIndexes } from "./events/mongo";
import type { Db } from "mongodb";
import {
  resolveRakunPluginContributions,
  runRakunPluginInitializers,
  assertRakunPluginFieldsDeclared,
} from "./plugins";

let initPromise: Promise<void> | null = null;
let initializedPluginIds = new Set<string>();
let eventReset: Promise<void> = Promise.resolve();

const releaseRuntimeServices = (): void => {
  closeCollaborationService();
  resetMemoryProfilerService();
  clearAuthRateLimits();
  resetMailService();
  resetEventLogService();
  resetMediaService();
  resetTranslationService();
};

const ensureLogger = (): void => {
  const bootstrapOptions = getRakunBootstrapOptions();

  if (!Logger) {
    createLogger(
      bootstrapOptions?.logger ?? {
        level: "info",
        prettify: true,
      },
    );
  }
};

const ensureMongo = (): void => {
  const bootstrapOptions = getRakunBootstrapOptions();

  if (!bootstrapOptions?.mongo) {
    throw new Error(
      "Rakun MongoDB is not configured. Pass `mongo` to `rakunBootstrap(...)` before serving Rakun requests.",
    );
  }

  createMongoConnection(bootstrapOptions.mongo);
};

const ensureMedia = (): void => {
  const bootstrapOptions = getRakunBootstrapOptions();
  const media = bootstrapOptions?.media;

  if (!media) return;

  createMediaService(media);
};

const ensureMail = (): void => {
  const bootstrapOptions = getRakunBootstrapOptions();
  const mail = bootstrapOptions?.mail;

  if (!mail) return;

  createMailService({
    ...mail,
    eventLog: getEventLogService(),
  });
};

const ensureEventLog = (
  db: Awaited<ReturnType<typeof getMongoService>>,
): void => {
  const bootstrapOptions = getRakunBootstrapOptions();

  createEventLogService(
    bootstrapOptions?.eventLog ?? {
      adapter: createMongoEventLogAdapter(
        db.rawDB as Parameters<typeof createMongoEventLogAdapter>[0],
      ),
    },
  );
};

const ensureTranslation = (): void => {
  const bootstrapOptions = getRakunBootstrapOptions();
  const translation = bootstrapOptions?.translation;

  if (!translation) return;

  createTranslationService(translation);
};

const ensureCollaboration = (): void => {
  const config = getRakunBootstrapOptions()?.collaboration;
  createCollaborationService(config);
};

const ensureMemoryProfiler = (
  db: Awaited<ReturnType<typeof getMongoService>>,
): void => {
  const config = getRakunBootstrapOptions()?.memoryProfiler;
  if (!config) return;
  createMemoryProfilerConnection(
    config,
    db.rawDB as Parameters<typeof createMemoryProfilerConnection>[1],
  );
};

export const ensureRakunInitialized = async () => {
  if (initPromise) {
    await initPromise;
    return;
  }

  initPromise = (async () => {
    await eventReset;
    const bootstrapOptions = getRakunBootstrapOptions();

    ensureLogger();
    ensureMongo();
    ensureMedia();
    ensureTranslation();
    ensureCollaboration();

    const db = await getMongoService();
    ensureEventLog(db);
    ensureMemoryProfiler(db);
    ensureMail();
    if (bootstrapOptions?.eventSystem?.enabled) {
      await createEventIndexes(db.rawDB as Db);
      // Check transaction support before accepting work; never degrade to standalone writes.
      await db.transaction(async () => undefined);
    }
    setEventService(
      createEventService(
        db,
        bootstrapOptions?.eventSystem ?? {},
        getEventLogService(),
        bootstrapOptions?.eventSystem?.enabled ? "durable" : "inline",
      ),
    );

    await runMigrations(db);
    await assertTenantsCanDisable(db.rawDB as Db);
    await runOwnershipMigration(db);
    await syncAdminRole(db);

    const shouldSyncRoutes = bootstrapOptions?.syncRoutes;

    if (shouldSyncRoutes !== false) {
      await syncConfiguredRoutes();
    }

    if (!bootstrapOptions) return;

    await runRakunPluginInitializers({
      plugins: bootstrapOptions.plugins,
      initializedPluginIds,
      context: {
        db,
        logger: Logger!,
        media: bootstrapOptions.media ? getMediaService() : undefined,
        mail: bootstrapOptions.mail ? getMailService() : undefined,
        eventLog: getEventLogService(),
        events: getEventService(),
        translation: hasTranslationService()
          ? getTranslationService()
          : undefined,
        options: bootstrapOptions,
      },
    });
    if (
      bootstrapOptions.eventSystem?.enabled &&
      bootstrapOptions.platform.deployment === "persistent"
    ) {
      getEventService().start();
    }
  })();

  try {
    await initPromise;
  } catch (error) {
    initPromise = null;
    if (hasEventService()) await getEventService().stop();
    setEventService(undefined);
    releaseRuntimeServices();
    await closeDatabase();
    await closeLogger();
    throw error;
  }
};

/** Release process resources created by Rakun so the runtime can stop or restart cleanly. */
export const shutdownRakun = async (): Promise<void> => {
  const initialization = initPromise;
  initPromise = null;
  if (initialization) await initialization.catch(() => undefined);
  await eventReset;
  if (hasEventService()) await getEventService().stop();
  setEventService(undefined);

  releaseRuntimeServices();
  initializedPluginIds = new Set();
  await closeDatabase();
  await closeLogger();
};

export const runWithRakunRequestTrace = <T>(
  method: string,
  url: string,
  run: () => T,
): T => {
  if (!Logger) {
    return run();
  }

  const printTrace = (startedAt: number, status: "ok" | "error") => {
    const bootstrapOptions = getRakunBootstrapOptions();

    if (!bootstrapOptions?.logger?.verbose && !Logger.isVerbose()) {
      return;
    }

    Logger.debug("Rakun request trace", {
      method,
      url,
      status,
      durationMs: Date.now() - startedAt,
      steps: Logger.getTrace(),
    });
  };

  return Logger.withTraceScope(() => {
    const startedAt = Date.now();
    Logger.addTrace(`${method} ${url}`);
    try {
      const result = run();

      if (
        result &&
        typeof result === "object" &&
        "then" in result &&
        typeof result.then === "function"
      ) {
        return result.then(
          (value: Awaited<T>) => {
            printTrace(startedAt, "ok");
            return value;
          },
          (error: unknown) => {
            printTrace(startedAt, "error");
            throw error;
          },
        ) as T;
      }

      printTrace(startedAt, "ok");
      return result;
    } catch (error) {
      printTrace(startedAt, "error");
      throw error;
    }
  });
};

export const rakunBootstrap = (options: RakunBootstrapOptions) => {
  if (options.login?.password === false && !options.login.adapters?.length) {
    throw new Error(
      "At least one login adapter is required when password login is disabled.",
    );
  }
  const fail2banMaxAttempts =
    options.login?.fail2ban === false
      ? undefined
      : options.login?.fail2ban?.maxAttempts
  if (
    fail2banMaxAttempts !== undefined &&
    (!Number.isInteger(fail2banMaxAttempts) ||
      fail2banMaxAttempts < 1 ||
      fail2banMaxAttempts > 100)
  ) {
    throw new Error('login.fail2ban.maxAttempts must be an integer from 1 to 100.')
  }
  const loginAdapterIds = new Set<string>();
  for (const adapter of options.login?.adapters ?? []) {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(adapter.id)) {
      throw new Error(
        `Invalid login adapter id "${adapter.id}". Use lowercase letters, numbers, underscores, and hyphens.`,
      );
    }
    if (loginAdapterIds.has(adapter.id)) {
      throw new Error(`Duplicate login adapter id "${adapter.id}".`);
    }
    loginAdapterIds.add(adapter.id);
  }

  const contributions = resolveRakunPluginContributions(options);
  const eventSystem = {
    ...options.eventSystem,
    events: [
      ...builtinEvents,
      ...(options.eventSystem?.events ?? []),
      ...contributions.plugins.flatMap((plugin) => plugin.eventSystem?.events ?? []),
    ],
    subscriptions: [
      ...builtinSubscriptions,
      ...(options.eventSystem?.subscriptions ?? []),
      ...contributions.plugins.flatMap((plugin) => plugin.eventSystem?.subscriptions ?? []),
    ],
    tasks: [
      ...builtinTasks,
      ...(options.eventSystem?.tasks ?? []),
      ...contributions.plugins.flatMap((plugin) => plugin.eventSystem?.tasks ?? []),
    ],
  };
  validateEventRegistry(eventSystem);
  if (hasEventService()) {
    const previousEvents = getEventService();
    setEventService(undefined);
    eventReset = previousEvents.stop();
  }
  const resolvedOptions: ResolvedRakunBootstrapOptions = {
    ...options,
    ...contributions,
    eventSystem,
    platform: resolvePlatform(options.platform),
  };

  setRakunBootstrapOptions(resolvedOptions);
  setPlatform(resolvedOptions.platform);
  setLiteralCatalog(resolvedOptions.literals);
  initPromise = null;
  initializedPluginIds = new Set();

  const configuredInternalContentTypes = {
    ...internalContentTypes,
    ...resolvedOptions.internalContentTypes,
  };
  assertRakunPluginFieldsDeclared(
    Object.values(configuredInternalContentTypes),
    resolvedOptions.fields,
  );
  applyManagerRoleHooks(configuredInternalContentTypes.ManagerRole);
  applyManagerUserHooks(configuredInternalContentTypes.ManagerUser);
  const routeableContentTypes = new Set(
    resolvedOptions.routes
      .filter((route) => route.hasPage)
      .map((route) => route.contentType),
  );

  clearExternalContentTypes();

  for (const ct of Object.values(configuredInternalContentTypes)) {
    // Host overrides retain the built-in type's ownership policy.
    ct.ownership ??= Object.values(internalContentTypes).find((builtin) => builtin.name === ct.name)?.ownership ?? false
    if (routeableContentTypes.has(ct.name)) {
      ct.enableDocumentVisibility();
      ct.enableSeoField(
        Fields.relation(internalContentTypes.Seo, "new").optional(),
      );
      if (ct.hasIterator) ct.enableTemplate();
    }
    registerInternalContentType(ct, { override: true });
  }

  for (const ct of resolvedOptions.contentTypes) {
    if (routeableContentTypes.has(ct.name)) {
      ct.enableDocumentVisibility();
      ct.enableSeoField(
        Fields.relation(internalContentTypes.Seo, "new").optional(),
      );
      if (ct.hasIterator) ct.enableTemplate();
    }
    registerContentType(ct, { override: true });
  }
};

export const ensureRakunBootstrap = (options: RakunBootstrapOptions) => {
  if (hasRakunBootstrapped()) {
    return;
  }

  rakunBootstrap(options);
};

export type { RakunBootstrapOptions, ResolvedRakunBootstrapOptions };
export {
  createCollaborationService,
  createCollaborationServiceFromAdapter,
  createMemoryCollaborationAdapter,
  closeCollaborationService,
  getCollaborationService,
  getCollaborationDiagnostics,
  type CollaborationAdapter,
  type CollaborationAdapterDiagnostics,
  type CollaborationPresence,
  type CollaborationPresenceState,
  type CollaborationRoomState,
  type CollaborationService,
  type CollaborationServiceConfig,
  type CollaborationServiceDiagnostics,
} from "./collaboration";
export type * from './memoryProfiler/types'
export {
  getRakunRuntimeDiagnostics,
  type RakunRuntimeDiagnostics,
} from "./diagnostics";
export type {
  AccountRecoveryConfig,
  PasswordResetMailProps,
} from "./auth/accountRecovery";
export { passwordResetMailTemplate } from "./auth/passwordResetMailTemplate";
export {
  createGitHubLoginAdapter,
  createGoogleLoginAdapter,
  createMicrosoftLoginAdapter,
  defineLoginAdapter,
  type GitHubLoginAdapterConfig,
  type GoogleLoginAdapterConfig,
  type LoginAdapter,
  type LoginAdapterAuthorizationInput,
  type LoginAdapterCallbackInput,
  type LoginAdapterIcon,
  type LoginAdapterIdentity,
  type LoginConfig,
  type MicrosoftLoginAdapterConfig,
  type PasswordFail2banConfig,
} from "./auth/loginAdapters";
export {
  defineRakunPlugin,
  assertRakunPluginFieldsDeclared,
  resolveRakunPluginContributions,
  runRakunPluginInitializers,
  type RakunPluginDefinition,
  type RakunPluginFieldDefinition,
  type RakunPluginInitContext,
  type RakunResolvedPluginContributions,
} from "./plugins";
export {
  getContentHookContext,
  runContentHookContext,
} from "./api/hooks/context";
export type {
  ContentHookContext,
  ContentHookContextStorage,
  ContentHookOperation,
  ContentHookRouteContext,
  ContentHookSurface,
  ContentTypeHooks,
} from "./lib/hooks";
export type {
  DynamicBindingSource,
  DynamicDataOptions,
  DynamicDocumentBindings,
  DynamicListBinding,
  DynamicListDocumentSource,
  DynamicListMapSource,
  DynamicNestedListSource,
  DynamicQueryCurrentValue,
  DynamicQueryDocumentValue,
  DynamicRelatedCollectionSource,
} from "./lib/dynamicData";
export {
  DYNAMIC_BINDINGS_FIELD_NAME,
  DYNAMIC_QUERY_CURRENT_VALUE_KEY,
  DYNAMIC_QUERY_DOCUMENT_VALUE_KEY,
  DynamicDataOptionsSchema,
  DynamicDocumentBindingsSchema,
  DynamicQueryCurrentValueSchema,
  DynamicQueryDocumentValueSchema,
  isDynamicDataSourceContentTypeAllowed,
} from "./lib/dynamicData";
export { getRakunBootstrapOptions } from "./bootstrapState";
export {
  closeDatabase,
  closeMongoService,
  createMongoConnection,
  createMongoService,
  getMongoService,
} from "./orm";
export type {
  DBMutationOptions,
  DBService,
  DBTransaction,
  DBTransactionErrorCode,
} from "./orm/dbService";
export { DbErrorTransaction } from "./orm/dbService";
export type { MongoConfig } from "./orm/database";
export {
  default as ContentType,
  DocumentVisibility,
  ModulePicker,
  type ContentTypeMigration,
  type ContentTypeMigrationContext,
  type ModulePicker as ModulePickerMetadata,
  type VersioningOptions,
} from "./lib/ContentType";
export * from "./lib/fields";
export * from "./translation";
export * from "./eventLog";
export * from "./events";
export { PublishContentTask, WithdrawContentTask, CreateBackupTask, schedulePublicationWindow, scheduleContentWithdrawal } from './events/builtinTasks'

export {
  type AnyRakunOperation,
  type AnyRakunOperationContract,
  type ApiErrorLogInput,
  type ApiOperationSuccessLogInput,
  createRakunOperationDefinitions,
  createManagerOperationContracts,
  createManagerOperationDefinitions,
  createOperationManifest,
  createOperationPath,
  createWebOperationContracts,
  createWebOperationDefinitions,
  defineOperation,
  defineOperationContract,
  mergeOperationContracts,
  recordApiError,
  recordApiOperationSuccess,
  type RakunOperationAccess,
  type RakunOperationContractDefinition,
  type RakunOperationContractMap,
  type RakunOperationDefinitionFromContract,
  type RakunOperationDefinition,
  type RakunOperationHttpMethod,
  type RakunOperationImplementationFromContract,
  type RakunOperationImplementationMap,
  type RakunOperationKind,
  type RakunOperationManifestFromContracts,
  type RakunOperationMeta,
  type RakunOperationMap,
  type RakunOperationSuccessArgs,
} from "./api/operations";
export { getPage as getRakunWebPage } from "./api/routes/web/page";
export { getPreviewPage as getRakunWebPreviewPage } from "./api/routes/web/previewPage";
export { getStaticPaths as getRakunWebStaticPaths } from "./api/routes/web/staticPaths";
export { getLlmsTxt as getRakunWebLlmsTxt } from "./api/routes/web/llms";
export {
  createRequestContext,
  type CookieOptions,
  type RakunRequestContext,
  type RakunRequestContextInput,
} from "./api/context";
export {
  authorizeRealtimeSubscription,
  type RealtimeSubscriptionAuthorization,
} from "./api/realtime";
export { getSessionCookie, setSessionCookie } from "./api/sessionCookie";
export {
  handleMediaBinaryUpload,
  type MediaBinaryUploadRequest,
  type MediaBinaryUploadResponse,
} from "./api/routes/manager/media/uploadBinary";
export { parseCookieHeader } from "./lib/utils/parseCookieHeader";
export {
  AUTH_IP_BLOCK_MANAGE_PERMISSION,
  getPermissionList,
  getOwnershipTransferPermission,
  hasPermissions,
  mapPermissions,
  type Permission,
} from "./lib/Permissions";
export type { LiteralCatalogInput } from "./literals";
export type { MaybeTranslatableValue, TranslatableValue } from "./lib/types";
export { getListField } from "./lib/utils/getListField";
export { getTranslation } from "./lib/utils/getTranslation";
export { encodeContentTypeForManager } from "./lib/Registry";
export {
  ITERATOR_FIELD_NAME,
  SEO_FIELD_NAME,
  TEMPLATE_FIELD_NAME,
  TEMPLATE_ORDER_FIELD_NAME,
} from "./lib/systemFields";
export {
  LOCALE_VARIANT_GROUP_FIELD,
  LOCALE_VARIANT_NAME_FIELD,
  LOCALE_VARIANT_ROLE_FIELD,
  LocaleVariantRole,
  getLocaleVariantGroupId,
  getLocaleVariantName,
  getLocaleVariantRole,
  isLocaleVariantDocument,
} from "./lib/localeVariants";
export { Id, isId, type Id as IdType } from "./lib/utils/id";
export { isTranslatableObject } from "./lib/utils/isTranslatableObject";
export { slugify } from "./lib/utils/slugify";
export * from "./api/utils";
export {
  Language,
  LlmsSettings,
  ManagerUser,
  Seo,
  SeoSettings,
} from "./internal-content-types";
export type { LanguageSchema } from "./internal-content-types/Language";
export type { ManagerUserSchema } from "./internal-content-types/ManagerUser";
export type { EncodedContentType } from "./lib/ContentType";
export type { ListOutput } from "./schemas/manager/list";
export type {
  FinalizeUploadInput,
  FinalizeUploadOutput,
} from "./schemas/manager/media/finalizeUpload";
export type {
  ReimportMediaInput,
  ReimportMediaOutput,
} from "./schemas/manager/media/reimportMedia";
export type {
  GeneratePosterInput,
  GeneratePosterOutput,
} from "./schemas/manager/media/generatePoster";
export type {
  ReplaceMediaInput,
  ReplaceMediaOutput,
} from "./schemas/manager/media/replaceMedia";
export type {
  GetMediaUrlInput,
  GetMediaUrlOutput,
} from "./schemas/manager/media/getMediaUrl";
export type {
  PrepareUploadInput,
  PrepareUploadOutput,
} from "./schemas/manager/media/prepareUpload";
export * from "./media";
export * from "./mail";
export * from "./contracts";
export * from "./web";
export * from "./platform";

export * from './commands'

export { runOwnershipMigration } from './orm/ownershipMigration'

export { withManagerSpace, getSpaceContext, type TenantConfig, type SpaceContext } from './tenants/context'

export { getPublicContext, withPublicContext, type PublicContext } from './tenants/publicContext'
