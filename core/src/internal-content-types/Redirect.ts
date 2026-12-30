import ContentType from "../lib/ContentType";
import { Fields } from "../lib/fields";
import type { DataFront } from "../lib/types";

export const Redirect = new ContentType({
  ownership: true,
  name: "Redirect",
  permissions: "Redirect",
  fields: {
    name: Fields.string().required(),
    routeChange: Fields.boolean().optional(),
    enabled: Fields.boolean().required(),
    sourcePath: Fields.string().required(),
    destinationPath: Fields.string().required(),
    statusMode: Fields.select([
      "301",
      "302",
      "307",
      "308",
      "custom",
    ]).required(),
    customStatus: Fields.number().min(300).max(399).optional(),
    preserveQuery: Fields.boolean().required(),
    headerName: Fields.string().optional(),
    headerMatchMode: Fields.select([
      "none",
      "exists",
      "equals",
      "contains",
      "startsWith",
      "regex",
    ]).required(),
    headerValue: Fields.string().optional(),
    functionName: Fields.select([
      "none",
      "acceptLanguageToParam",
      "headerValueToParam",
    ]).required(),
    functionConfig: Fields.string().type("Textarea").optional(),
  },
  listFields: [
    "name",
    "enabled",
    "sourcePath",
    "destinationPath",
    "statusMode",
    "functionName",
  ],
  uniques: [["sourcePath", "headerName", "headerValue"]],
}).hideFromManager();

export type Redirect = typeof Redirect;
export type RedirectSchema = DataFront<Redirect>;
