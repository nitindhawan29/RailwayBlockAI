import jwt from "jsonwebtoken";
import prisma from "../config/prisma.js";
import { AUTH_COOKIE_NAME, getJwtSecret } from "../config/auth.js";
import createHttpError from "../utils/httpError.js";
import { authUserSelect } from "../utils/safeUser.js";

const authenticationError = () =>
  createHttpError(401, "Authentication required");

const authenticate = async (req, res, next) => {
  const token = req.cookies?.[AUTH_COOKIE_NAME];

  if (!token) {
    return next(authenticationError());
  }

  let payload;

  try {
    payload = jwt.verify(token, getJwtSecret());
  } catch {
    return next(authenticationError());
  }

  const userId = Number(payload?.sub);

  if (!Number.isInteger(userId) || userId <= 0) {
    return next(authenticationError());
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: authUserSelect,
    });

    if (!user || !user.isActive) {
      return next(authenticationError());
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

export default authenticate;
