import { describe, expect, it } from "bun:test";

import { ContentTemplate, TemplateContent } from "../../internal-content-types";
import ContentType from "../../lib/ContentType";
import { Fields } from "../../lib/fields";
import {
  encodeContentTypeForManager,
  registerContentType,
} from "../../lib/Registry";
import { ITERATOR_FIELD_NAME } from "../../lib/systemFields";
import type { DBService } from "../../orm/dbService";
import {
  applyContentTemplate,
  getContentTemplate,
  saveContentTemplate,
  validateContentTemplate,
} from "./contentTemplate";

const Body = new ContentType({
  name: "TemplateTestBody",
  fields: { body: Fields.string() },
});

const Hero = new ContentType({
  name: "TemplateTestHero",
  fields: { title: Fields.string() },
});

const LayoutWithInfo = new ContentType({
  name: "TemplateTestLayoutWithInfo",
  fields: {
    info: Fields.string(),
    blocks: Fields.blocks([]),
  },
});

const UseCase = new ContentType({
  name: "TemplateTestUseCase",
  dynamicDataSource: true,
  fields: { title: Fields.string() },
  iterator: [
    { contentType: Body, type: "new" },
    { contentType: Hero, type: "new" },
    { contentType: LayoutWithInfo, type: "new" },
  ],
}).enableTemplate();

const inline = (
  contentType: ContentType,
  data: Record<string, unknown> = {}
) => ({
  name: contentType.name,
  value: {
    type: "new" as const,
    data: { _type: contentType.name, ...data },
  },
});

const nestedTemplate = () => [
  { ...inline(Hero, { title: "Shared hero" }), uid: "hero" },
  {
    ...inline(LayoutWithInfo, {
      info: "Shared aside",
      blocks: [],
    }),
    uid: "layout",
  },
];

const createFakeDb = () => {
  let template:
    | {
        _id: string;
        _type: typeof ContentTemplate.name;
        contentType: string;
        payload: string;
        revision: number;
      }
    | undefined;

  const db = {
    find: async (contentType: ContentType) =>
      contentType.name === ContentTemplate.name ? (template ?? null) : null,
    create: async (
      _contentType: ContentType,
      data: Record<string, unknown>
    ) => {
      template = {
        _id: "template",
        _type: ContentTemplate.name,
        contentType: String(data.contentType),
        payload: String(data.payload),
        revision: Number(data.revision),
      };
      return template;
    },
    update: async (
      _contentType: ContentType,
      _id: string,
      data: Record<string, unknown>
    ) => {
      template = { ...template!, ...data };
      return template;
    },
  } as unknown as DBService;

  return db;
};

describe("content template", () => {
  it("preserves dates while expanding template modules", () => {
    const publishedAt = new Date("2026-08-14T16:12:00.000Z");
    const assembled = applyContentTemplate(
      [
        {
          name: "DatedModule",
          value: { publishedAt },
        },
      ],
      []
    ) as Array<{ value: { publishedAt: Date } }>;

    expect(assembled[0]?.value.publishedAt).toBe(publishedAt);
  });

  it("does not offer Content in root or nested template pickers", () => {
    const encoded = encodeContentTypeForManager(UseCase);
    const templateField = encoded.templateField as {
      fields: Array<{
        name: string;
        field: {
          contentType?: {
            fields: Record<string, { fields?: Array<{ name: string }> }>;
          };
        };
      }>;
    };

    expect(templateField.fields.map((entry) => entry.name)).not.toContain(
      TemplateContent.name
    );
    const wrapper = templateField.fields.find(
      (entry) => entry.name === LayoutWithInfo.name
    );
    expect(
      wrapper?.field.contentType?.fields.blocks?.fields?.map(
        (entry) => entry.name
      )
    ).not.toContain(TemplateContent.name);
  });

  it("accepts templates containing only ordinary modules", () => {
    expect(validateContentTemplate(UseCase, nestedTemplate())).toEqual(
      nestedTemplate()
    );
  });

  it("accepts empty templates and rejects legacy Content slots and duplicate identities", () => {
    expect(validateContentTemplate(UseCase, [])).toEqual([]);
    expect(() =>
      validateContentTemplate(UseCase, [
        {
          name: TemplateContent.name,
          value: { type: "new", data: { _type: TemplateContent.name } },
        },
      ])
    ).toThrow();
    expect(() =>
      validateContentTemplate(UseCase, [
        nestedTemplate()[0],
        nestedTemplate()[0],
      ])
    ).toThrow("unique");
  });

  it("keeps stable identities across saves and reorders", () => {
    const modules = validateContentTemplate(UseCase, nestedTemplate());
    expect(validateContentTemplate(UseCase, modules.toReversed())).toEqual(
      modules.toReversed()
    );
  });

  it("persists revisions without materializing the template into documents", async () => {
    const db = createFakeDb();
    const created = await saveContentTemplate({
      contentType: UseCase,
      db,
      modules: nestedTemplate(),
    });

    expect(created.revision).toBe(1);
    expect(await getContentTemplate(db, UseCase)).toMatchObject({
      configured: true,
      modules: nestedTemplate(),
      revision: 1,
    });

    await expect(
      saveContentTemplate({
        contentType: UseCase,
        db,
        expectedRevision: 0,
        modules: nestedTemplate(),
      })
    ).rejects.toThrow("modified by another user");
  });

  it("preserves page module anchors through content validation", () => {
    const modules = [
      {
        ...inline(Body, { body: "Page body" }),
        uid: "page-module",
        templateBefore: "hero",
      },
    ];
    const parsed = UseCase.getInputSchema().parse({
      _type: UseCase.name,
      title: "Page",
      [ITERATOR_FIELD_NAME]: modules,
    });
    expect(parsed[ITERATOR_FIELD_NAME]).toEqual(modules);
  });

  it("does not reuse deleted shared identities for new API modules", async () => {
    const db = createFakeDb();
    const first = await saveContentTemplate({
      contentType: UseCase,
      db,
      modules: [inline(Hero, { title: "First" })],
    });
    const second = await saveContentTemplate({
      contentType: UseCase,
      db,
      expectedRevision: first.revision,
      modules: [inline(Hero, { title: "Replacement" })],
    });

    expect((first.modules?.[0] as { uid: string }).uid).not.toBe(
      (second.modules?.[0] as { uid: string }).uid
    );
  });

  it("interleaves document modules before, between and after shared modules", () => {
    const before = {
      ...inline(Body, { body: "Before" }),
      templateBefore: "hero",
    };
    const between = {
      ...inline(Body, { body: "Between" }),
      templateBefore: "layout",
    };
    const after = inline(Body, { body: "After" });
    const template = nestedTemplate();
    expect(applyContentTemplate(template, [before, between, after])).toEqual([
      before,
      template[0],
      between,
      template[1],
      after,
    ]);
    expect(
      applyContentTemplate(template.slice(0, 1), [between, after])
    ).toEqual([template[0], between, after]);
  });

  it("persists a page-specific shared order without copying shared values", () => {
    const template = nestedTemplate();
    const body = { ...inline(Body, { body: "Page body" }), templateBefore: "hero" };
    const input = UseCase.getInputSchema().parse({
      _type: UseCase.name, title: "Page", _templateOrder: ["layout", "hero"],
      [ITERATOR_FIELD_NAME]: [body],
    });
    expect(input._templateOrder).toEqual(["layout", "hero"]);
    expect(applyContentTemplate(template, [body], input._templateOrder)).toEqual([
      template[1], body, template[0],
    ]);
    expect(applyContentTemplate(template, [], ["missing", "layout", "layout"])).toEqual([
      template[1], template[0],
    ]);
    expect(input[ITERATOR_FIELD_NAME]).toEqual([body]);
  });

  it("keeps shared module bindings scoped to the current document", async () => {
    registerContentType(UseCase);
    registerContentType(Hero);
    const template = [
      inline(Hero, {
        _bindings: {
          fields: {
            title: {
              contentType: UseCase.name,
              path: "title",
            },
          },
        },
      }),
    ];
    const document = {
      _type: UseCase.name,
      title: "Use case title",
      [ITERATOR_FIELD_NAME]: applyContentTemplate(template, []),
    };
    const { resolveDynamicData } = await import("./dynamicData");
    const resolved = await resolveDynamicData(document, {
      db: {} as DBService,
      contentType: UseCase,
      surface: "web",
    });
    const hero = resolved[ITERATOR_FIELD_NAME][0] as {
      value: { data: { title: string } };
    };

    expect(hero.value.data.title).toBe("Use case title");
  });
});
