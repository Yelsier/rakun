import { publicReadFilter } from '../../tenants/publicContext'
import { scopedFilter } from '../../tenants/context'
import type { Db } from "mongodb";
import type { MongoOperationContext } from "../mongoContext";

import { checkFailureCase } from "../dbService";
import { transformObjectIdsToStrings } from "../utils/transformObjectIdsToStrings";
import { transformStringToObjectIds } from "../utils/transformStringToObjectIds";
import ContentType from "../../lib/ContentType";
import { DBOutput, FieldsQuery, Filter } from "../../lib/types";

export const findHandler =
  (db: Db, context?: MongoOperationContext) =>
  async <T extends ContentType>(
    contentType: T,
    filter: Filter<T>,
    fields?: FieldsQuery<T>,
  ): Promise<DBOutput<T> | null> => {
    checkFailureCase("FoundError");

    const document = transformObjectIdsToStrings(
      await db
        .collection(contentType.name)
        .findOne<
          DBOutput<T>
        >(transformStringToObjectIds(publicReadFilter(contentType, scopedFilter(contentType, filter || {}))), { ...context, projection: fields }),
    );

    return document;
  };
