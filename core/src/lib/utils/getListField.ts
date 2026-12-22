import type { MaybeTranslatableValue } from "../types";
import { getTitleText } from "../fields/Title";
import { isTranslatableObject } from "./isTranslatableObject";

export const getListField = (
  data: {
    [x: string]: unknown;
    _id: string;
  },
  fields: string[],
): MaybeTranslatableValue<string> => {
  for (const f of fields) {
    if (data[f]) {
      const value = data[f];
      if (isTranslatableObject(value)) {
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [key, getTitleText(item) ?? item]),
        ) as MaybeTranslatableValue<string>;
      }
      return (getTitleText(value) ?? value) as MaybeTranslatableValue<string>;
    }
  }

  if ("_id" in data) {
    return data._id;
  }

  return "[Empty object]";
};
