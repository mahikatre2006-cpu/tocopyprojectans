import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { RefreshToken } from "../models/RefreshToken.js";
import { toPublicUser, User } from "../models/User.js";
import { AppError } from "../utils/errors.js";
import { generateRefreshToken, hashRefreshToken, signAccessToken } from "../utils/tokens.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A just-rotated refresh token may be presented again within this window without it counting as
 * theft: two browser tabs refreshing at the same moment share one cookie jar, so the loser of the
 * race legitimately sends the old token.
 */
export const REFRESH_GRACE_MS = 10_000;

const invalidCredentials = () =>
  new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
const refreshInvalid = () =>
  new AppError(401, "REFRESH_INVALID", "Your session has expired. Please log in again.");

/**
 * Authentication logic. Knows nothing about HTTP (no req/res); controllers translate.
 * `ctx` is { ip, userAgent } and is only used for audit fields and log lines.
 */
export function createAuthService({ env, logger }) {
  let dummyHash; // lets login take the same time whether or not the email exists

  const hashPassword = (password) => bcrypt.hash(password, env.BCRYPT_COST);

  async function newSession(user, ctx, family = randomUUID()) {
    const refreshToken = generateRefreshToken();
    await RefreshToken.create({
      userId: user._id,
      tokenHash: hashRefreshToken(refreshToken, env.JWT_REFRESH_SECRET),
      family,
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
      userAgent: ctx?.userAgent?.slice(0, 300),
      ip: ctx?.ip,
    });
    return { accessToken: signAccessToken(user, env), refreshToken };
  }

  async function revokeFamily(family) {
    await RefreshToken.updateMany({ family, revokedAt: null }, { $set: { revokedAt: new Date() } });
  }

  async function register({ email, password, displayName }, ctx) {
    const passwordHash = await hashPassword(password);

    let user;
    try {
      user = await User.create({ email, passwordHash, displayName });
    } catch (err) {
      if (err?.code === 11000) {
        throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.");
      }
      throw err;
    }

    logger.info({ event: "auth.register", userId: String(user._id) }, "user registered");
    return { user: toPublicUser(user), ...(await newSession(user, ctx)) };
  }

  async function login({ email, password }, ctx) {
    const user = await User.findOne({ email }).select("+passwordHash");

    dummyHash ??= hashPassword("boardly-timing-equaliser-1");
    const matches = await bcrypt.compare(password, user ? user.passwordHash : await dummyHash);

    if (!user || !matches) {
      logger.warn({ event: "auth.login_failed", ip: ctx?.ip }, "login failed");
      throw invalidCredentials();
    }

    return { user: toPublicUser(user), ...(await newSession(user, ctx)) };
  }

  /**
   * Exchange a refresh token for a new access token.
   * Returns { user, accessToken, refreshToken } where refreshToken is null when the caller must NOT
   * set a new cookie (grace-window replay: the winning request already did).
   */
  async function refresh(rawToken, ctx) {
    if (!rawToken || typeof rawToken !== "string") throw refreshInvalid();

    const tokenHash = hashRefreshToken(rawToken, env.JWT_REFRESH_SECRET);
    const doc = await RefreshToken.findOne({ tokenHash });
    if (!doc || doc.revokedAt || doc.expiresAt <= new Date()) throw refreshInvalid();

    const user = await User.findById(doc.userId);
    if (!user) {
      await revokeFamily(doc.family);
      throw refreshInvalid();
    }

    // Atomically claim the rotation. Exactly one concurrent request can win this update.
    const claimed = await RefreshToken.updateOne(
      { _id: doc._id, rotatedAt: null, revokedAt: null },
      { $set: { rotatedAt: new Date() } },
    );

    if (claimed.modifiedCount === 1) {
      return { user: toPublicUser(user), ...(await newSession(user, ctx, doc.family)) };
    }

    // Already rotated: either a harmless concurrent-tab race or a stolen token being replayed.
    const current = (await RefreshToken.findById(doc._id)) ?? doc;
    const rotatedAt = current.rotatedAt?.getTime() ?? 0;
    if (!current.revokedAt && Date.now() - rotatedAt <= REFRESH_GRACE_MS) {
      return {
        user: toPublicUser(user),
        accessToken: signAccessToken(user, env),
        refreshToken: null,
      };
    }

    await revokeFamily(doc.family);
    logger.warn(
      { event: "auth.refresh_reuse", userId: String(user._id), ip: ctx?.ip },
      "refresh token reuse detected - session revoked",
    );
    throw new AppError(
      401,
      "REFRESH_REUSED",
      "Your session is no longer valid. Please log in again.",
    );
  }

  /** Ends the session the token belongs to. Never throws for unknown tokens (logout is idempotent). */
  async function logout(rawToken) {
    if (!rawToken || typeof rawToken !== "string") return;
    const doc = await RefreshToken.findOne({
      tokenHash: hashRefreshToken(rawToken, env.JWT_REFRESH_SECRET),
    });
    if (doc) await revokeFamily(doc.family);
  }

  async function getUser(userId) {
    const user = await User.findById(userId);
    if (!user) throw AppError.unauthenticated();
    return toPublicUser(user);
  }

  /**
   * Update display name and/or password. A password change signs the user out everywhere else
   * (all refresh tokens revoked) and starts a fresh session for the caller.
   */
  async function updateProfile(userId, { displayName, currentPassword, newPassword }, ctx) {
    const user = await User.findById(userId).select("+passwordHash");
    if (!user) throw AppError.unauthenticated();

    let passwordChanged = false;
    if (newPassword !== undefined) {
      if (!(await bcrypt.compare(currentPassword ?? "", user.passwordHash))) {
        throw AppError.badRequest("Current password is incorrect.", [
          { path: "currentPassword", message: "Current password is incorrect." },
        ]);
      }
      user.passwordHash = await hashPassword(newPassword);
      passwordChanged = true;
    }
    if (displayName !== undefined) user.displayName = displayName;
    await user.save();

    let session = null;
    if (passwordChanged) {
      await RefreshToken.updateMany(
        { userId: user._id, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      session = await newSession(user, ctx);
      logger.info({ event: "auth.password_changed", userId: String(user._id) }, "password changed");
    }

    return {
      user: toPublicUser(user),
      accessToken: session?.accessToken ?? signAccessToken(user, env),
      refreshToken: session?.refreshToken ?? null,
    };
  }

  return { register, login, refresh, logout, getUser, updateProfile };
}
