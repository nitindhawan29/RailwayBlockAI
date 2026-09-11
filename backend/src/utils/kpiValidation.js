import createHttpError from "./httpError.js";
import { parsePlanningReadId } from "./planningReadValidation.js";

const OPERATIONS_QUERY_FIELDS = new Set(["planningRunId"]);

export const parseOperationsDashboardQuery = (query) => {
  const unsupported = Object.keys(query).find(
    (field) => !OPERATIONS_QUERY_FIELDS.has(field),
  );
  if (unsupported) {
    throw createHttpError(400, `${unsupported} is not a supported filter`);
  }
  return query.planningRunId === undefined
    ? {}
    : {
        planningRunId: parsePlanningReadId(
          query.planningRunId,
          "planningRunId",
        ),
      };
};
