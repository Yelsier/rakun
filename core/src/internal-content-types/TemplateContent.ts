import ContentType from "../lib/ContentType";

/** @deprecated Legacy migration marker. No longer available in template pickers. */
export const TemplateContent = new ContentType({
  name: "TemplateContent",
  fields: {},
  modulePicker: {
    title: "contentEdit.templateContent",
    description: "contentEdit.templateContentDescription",
    icon: "BetweenHorizontalStart",
  },
}).hideFromManager();

export type TemplateContent = typeof TemplateContent;
