import { describe, expect, it, spyOn } from "bun:test";
import sharp from "sharp";

import { createMediaServiceFromAdapter } from "../../../../media/mediaService";
import type { StorageAdapter } from "../../../../media/adapters";
import { createMediaService, resetMediaService } from "../../../../media";
import * as orm from "../../../../orm";
import { Media } from "../../../../internal-content-types";
import { createLogger } from "../../../../lib/Logger";
import { registerInternalContentType } from "../../../../lib/Registry";
import { reimportMediaHandler, storeReimportedImage } from "./reimportMedia";
import { createEventService, setEventService } from "../../../../events";
import { builtinEvents } from "../../../../commands/events";
import { builtinSubscriptions } from "../../../../commands/subscriptions";

const makeImage = () =>
  sharp({
    create: {
      width: 1000,
      height: 500,
      channels: 3,
      background: "#336699",
    },
  })
    .png()
    .toBuffer();

const createAdapter = ({
  failAt,
}: {
  failAt?: number;
} = {}) => {
  const storedKeys: string[] = [];
  const deletedKeys: string[] = [];
  let putCount = 0;

  const adapter: StorageAdapter = {
    async createPresignedPut(input) {
      return { url: "/upload", key: input.key };
    },
    async putObject(input) {
      putCount += 1;
      if (putCount === failAt) throw new Error("simulated storage failure");
      storedKeys.push(input.key);
    },
    async headObject() {
      return { size: 1, mime: "image/png" };
    },
    async createPresignedGet() {
      return { url: "/media", expiresAt: new Date() };
    },
    async deleteObject(input) {
      deletedKeys.push(input.key);
    },
    publicUrl() {
      return null;
    },
  };

  return { adapter, storedKeys, deletedKeys };
};

const optimizeOptions = {
  format: "webp" as const,
  quality: 80,
  generatePreview: false,
  generateSizes: true,
  responsiveSizes: [320, 640],
  minBytesToOptimize: 10_000_000,
  previewMaxWidth: 32,
};

describe("storeReimportedImage", () => {
  it("stores the replacement and responsive sizes under a new key", async () => {
    const { adapter, storedKeys } = createAdapter();
    const mediaService = createMediaServiceFromAdapter({ adapter });

    const result = await storeReimportedImage({
      mediaService,
      source: await makeImage(),
      fileName: "legacy.png",
      mime: "image/png",
      access: "public",
      optimizeOptions,
    });

    expect(result.sizes?.map((size) => size.width)).toEqual([320, 640]);
    expect(storedKeys).toEqual([
      result.key,
      ...(result.sizes?.map((size) => size.key) ?? []),
    ]);
    expect(new Set(storedKeys).size).toBe(3);
  });

  it("removes newly written objects when storage fails midway", async () => {
    const { adapter, storedKeys, deletedKeys } = createAdapter({ failAt: 2 });
    const mediaService = createMediaServiceFromAdapter({ adapter });

    await expect(
      storeReimportedImage({
        mediaService,
        source: await makeImage(),
        fileName: "legacy.png",
        mime: "image/png",
        access: "public",
        optimizeOptions,
      }),
    ).rejects.toThrow("simulated storage failure");

    expect(deletedKeys).toEqual(storedKeys);
  });
});

describe("reimportMediaHandler source reads", () => {
  for (const access of ["public", "private"] as const) {
    it(`reimports ${access} media with a relative browser URL without HTTP`, async () => {
      createLogger({ level: "fatal" });
      registerInternalContentType(Media);
      const source = await makeImage();
      const { adapter, storedKeys, deletedKeys } = createAdapter();
      const existing = {
        _id: "media-id",
        _type: "Media",
        name: "Example",
        originalName: "legacy.png",
        key: `${access}/old.png`,
        access,
        mime: "image/png",
        size: source.length,
        owner: { type: "user", id: "user-id" },
        createdBy: "user-id",
        uploadedAt: new Date(),
      };
      const reads: unknown[] = [];
      adapter.readObject = async (input) => {
        reads.push(input);
        return source;
      };
      adapter.publicUrl = () =>
        access === "public" ? "/api/media/old.png" : null;
      createMediaService({ adapter });
      const user = {
        _id: "user-id",
        _type: "ManagerUser" as const,
        user: "test",
        email: "test@example.test",
        twoFactorEnabled: false,
        role: {
          _id: "role",
          _type: "ManagerRole" as const,
          name: "Editor",
          permissions: ["content.Media.own"],
        },
      };
      let stored = existing;
      const database = {
        find: async (_type: unknown, filter: { $or?: { key?: string }[] }) =>
          filter.$or ? (filter.$or.some((entry) => entry.key === stored.key) ? stored : null) : stored,
        get: async () => stored,
        update: async (_type: unknown, _id: unknown, data: object) =>
          (stored = { ...stored, ...data }),
        findDependencies: async () => [],
        list: async (_type: unknown, query: { filter?: { posterMediaId?: string } }) => ({
          items: query.filter?.posterMediaId ? [] : [stored],
        }),
      };
      setEventService(
        createEventService(
          database as never,
          {
            events: builtinEvents,
            subscriptions: builtinSubscriptions.filter(
              (subscription) => subscription.id === "rakun.media.cleanup",
            ),
          },
          undefined,
          "inline",
        ),
      );
      const dbSpy = spyOn(orm, "getMongoService").mockResolvedValue(
        database as unknown as Awaited<ReturnType<typeof orm.getMongoService>>,
      );
      const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(() => {
        throw new Error("must not fetch a browser URL");
      });
      try {
        const result = await reimportMediaHandler({
          input: { id: existing._id, optimizeOptions },
          ctx: { user, getUser: () => user },
        });
        expect(result._id).toBe(existing._id);
        expect(result.mime).toBe("image/png");
        expect(result.sizes?.length).toBe(2);
        expect(reads).toEqual([{ key: existing.key, access }]);
        expect(storedKeys).toHaveLength(3);
        expect(deletedKeys).toEqual([existing.key]);
        expect(fetchSpy).not.toHaveBeenCalled();

        adapter.readObject = async () => {
          throw Object.assign(new Error("missing"), { code: "ENOENT" });
        };
        await expect(
          reimportMediaHandler({
            input: { id: existing._id, optimizeOptions },
            ctx: { user, getUser: () => user },
          }),
        ).rejects.toThrow("NOT_FOUND");
        expect(storedKeys).toHaveLength(3);
        adapter.readObject = async () => {
          throw new Error("unavailable storage");
        };
        await expect(
          reimportMediaHandler({
            input: { id: existing._id, optimizeOptions },
            ctx: { user, getUser: () => user },
          }),
        ).rejects.toMatchObject({ message: "Failed to read media object" });
        expect(storedKeys).toHaveLength(3);
      } finally {
        setEventService(undefined);
        fetchSpy.mockRestore();
        dbSpy.mockRestore();
        resetMediaService();
      }
    });
  }
});
