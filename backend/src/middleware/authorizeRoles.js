import createHttpError from "../utils/httpError.js";

const authorizeRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return next(createHttpError(401, "Authentication required"));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(createHttpError(403, "You are not authorized for this action"));
  }

  return next();
};

export default authorizeRoles;
