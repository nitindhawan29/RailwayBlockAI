import createHttpError from "../utils/httpError.js";

export const AUTH_COOKIE_NAME = "railway_auth";

export const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw createHttpError(500, "Authentication is not configured");
  }

  return process.env.JWT_SECRET;
};

export const getJwtExpiresIn = () => process.env.JWT_EXPIRES_IN || "8h";

const baseCookieOptions = () => ({
  httpOnly: true,
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
});

export const getAuthCookieOptions = (maxAge) => ({
  ...baseCookieOptions(),
  maxAge,
});

export const getClearAuthCookieOptions = () => baseCookieOptions();
