import { describe, expect, it } from "bun:test";

import ContentType from "../../../lib/ContentType";
import { Fields } from "../../../lib/fields";
import {
  LOCALE_VARIANT_GROUP_FIELD,
  LOCALE_VARIANT_NAME_FIELD,
  LOCALE_VARIANT_ROLE_FIELD,
} from "../../../lib/localeVariants";
import {
  cloneForLocaleVariant,
  getPublicRoutePath,
} from "./localeVariants";

const Page = new ContentType({
  name: "NamedVariantPage",
  fields: {
    title: Fields.string().required(),
  },
});

describe("cloneForLocaleVariant", () => {
  it("stores the new identifying name separately from the title", () => {
    const clone = cloneForLocaleVariant(
      Page,
      {
        _id: "primary-id",
        _type: Page.name,
        title: "Shared title",
        [LOCALE_VARIANT_NAME_FIELD]: "Old name",
      },
      "  Homepage redesign  ",
    );

    expect(clone.title).toBe("Shared title");
    expect(clone[LOCALE_VARIANT_GROUP_FIELD]).toBe("primary-id");
    expect(clone[LOCALE_VARIANT_NAME_FIELD]).toBe("Homepage redesign");
    expect(clone[LOCALE_VARIANT_ROLE_FIELD]).toBe("variant");
  });
});

describe("getPublicRoutePath", () => {
  const routeMaps = [
    {
      contentTypeId: "page-id",
      languageId: "language-id",
      path: "/published-page",
    },
    {
      contentTypeId: "hidden-page-id",
      languageId: "language-id",
      path: "/articles/hidden-page-id/",
    },
    {
      contentTypeId: "hidden-page-id",
      languageId: "spanish-language-id",
      path: "/es/articles/hidden-page-id/",
    },
  ];

  it("returns the exact language route for published documents", () => {
    expect(
      getPublicRoutePath({
        documentVisibility: true,
        document: { _id: "page-id", _visibility: "published" },
        languageId: "language-id",
        routeMaps,
      }),
    ).toBe("/published-page");
    expect(
      getPublicRoutePath({
        documentVisibility: true,
        document: { _id: "page-id", _visibility: "published" },
        languageId: "other-language",
        routeMaps,
      }),
    ).toBeUndefined();
  });

  it("returns the hidden document's identifier route in the selected language", () => {
    expect(
      getPublicRoutePath({
        documentVisibility: true,
        document: { _id: "hidden-page-id", _visibility: "hidden" },
        languageId: "spanish-language-id",
        routeMaps,
      }),
    ).toBe("/es/articles/hidden-page-id/");
  });

  it("omits hidden documents without a route for that exact language and variant", () => {
    for (const [documentId, languageId] of [
      ["hidden-page-id", "other-language"],
      ["unassigned-variant-id", "language-id"],
    ]) {
      expect(
        getPublicRoutePath({
          documentVisibility: true,
          document: { _id: documentId, _visibility: "hidden" },
          languageId,
          routeMaps,
        }),
      ).toBeUndefined();
    }
  });

  it("omits drafts, trash and missing visibility even with a stale route map", () => {
    for (const visibility of ["draft", "trash", undefined]) {
      expect(
        getPublicRoutePath({
          documentVisibility: true,
          document: { _id: "page-id", _visibility: visibility },
          languageId: "language-id",
          routeMaps,
        }),
      ).toBeUndefined();
    }
    expect(
      getPublicRoutePath({
        documentVisibility: true,
        document: { _id: "page-id", _visibility: "hidden", _trashed: true },
        languageId: "language-id",
        routeMaps,
      }),
    ).toBeUndefined();
  });

  it("treats routed content types without visibility controls as public", () => {
    expect(
      getPublicRoutePath({
        documentVisibility: false,
        document: { _id: "page-id" },
        languageId: "language-id",
        routeMaps,
      }),
    ).toBe("/published-page");
  });
});
