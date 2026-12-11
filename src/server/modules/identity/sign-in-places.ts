// Where each Owner signs in from (LOG-3, SPEC-identity "T24: design", part 3): their devices and
// countries, so a sign-in on a new device or from a new country alerts them. Owners only.
// - A device is a browser holding the device cookie: 32 random bytes, HttpOnly, SameSite=Strict,
//   Secure in production, for 400 days. Only its SHA-256 hash is stored, 10 devices per Owner at
//   most. It signs nobody in: the password and code are still needed.
// - The country comes from DB-IP's data, in memory (geo.ts). Private and unknown addresses have
//   none, so they never alert.
// - The first device and the first country don't alert: there's nothing to compare them with.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { knownDevices, memberships, ownerCountries } from '../../db/schema/index.ts';
import type { CountryLookup } from '../../security/geo.ts';
import type { Alerts } from './alerts.ts';

export const deviceDays = 400;
export const devicesPerOwner = 10;
const day = 24 * 60 * 60_000;

/** `__Host-erp_device` in production, so only this origin over HTTPS can set it. */
export function deviceCookieName(config: AppConfig): string {
  return config.nodeEnv === 'production' ? '__Host-erp_device' : 'erp_device';
}

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
/** 32 random bytes in base64url are 43 characters. */
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export interface SignInPlaceOptions {
  config: AppConfig;
  db: Database;
  alerts: Alerts;
  countryOf: CountryLookup;
  now: () => Date;
}

export interface SignIn {
  userId: string;
  company: { id: string; slug: string; name: string };
}

export type RecordSignInPlace = (
  request: FastifyRequest,
  reply: FastifyReply,
  signIn: SignIn,
) => Promise<void>;

/**
 * What the sign-in routes call after a successful sign-in. A failure here is logged and never
 * fails the sign-in: the person is in either way.
 */
export function createSignInPlaces(options: SignInPlaceOptions): RecordSignInPlace {
  return async (request, reply, signIn) => {
    try {
      await recordSignInPlace(request, reply, options, signIn);
    } catch (error) {
      request.log.error({ err: error }, 'sign-in place not recorded');
    }
  };
}

/**
 * Records a successful sign-in's device and country, and alerts the Owner when either is new.
 * Does nothing for a Manager or an Employee.
 */
export async function recordSignInPlace(
  request: FastifyRequest,
  reply: FastifyReply,
  options: SignInPlaceOptions,
  { userId, company }: SignIn,
): Promise<void> {
  const { config, db, alerts, countryOf } = options;
  const [membership] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.companyId, company.id)));
  if (membership?.role !== 'owner') return;
  const at = options.now();

  const devices = await db
    .select({ id: knownDevices.id, tokenHash: knownDevices.tokenHash })
    .from(knownDevices)
    .where(eq(knownDevices.userId, userId))
    .orderBy(desc(knownDevices.lastSeenAt));
  const cookieName = deviceCookieName(config);
  const presented = request.cookies[cookieName];
  const hash = presented !== undefined && tokenPattern.test(presented) ? hashOf(presented) : '';
  const known = devices.find((device) => device.tokenHash === hash);
  const newDevice = known === undefined && devices.length > 0;
  if (known === undefined) {
    // A new device, or someone else's cookie on a shared computer: this person gets their own.
    const token = randomBytes(32).toString('base64url');
    await db.insert(knownDevices).values({
      id: randomUUID(),
      userId,
      tokenHash: hashOf(token),
      createdAt: at,
      lastSeenAt: at,
    });
    const oldest = devices.slice(devicesPerOwner - 1).map((device) => device.id);
    if (oldest.length > 0) await db.delete(knownDevices).where(inArray(knownDevices.id, oldest));
    void reply.setCookie(cookieName, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: config.nodeEnv === 'production',
      maxAge: (deviceDays * day) / 1000,
    });
  } else {
    await db.update(knownDevices).set({ lastSeenAt: at }).where(eq(knownDevices.id, known.id));
  }

  const country = countryOf(request.ip);
  let newCountry = false;
  if (country !== undefined) {
    const seen = await db
      .select({ id: ownerCountries.id, country: ownerCountries.country })
      .from(ownerCountries)
      .where(eq(ownerCountries.userId, userId));
    const match = seen.find((row) => row.country === country);
    if (match === undefined) {
      newCountry = seen.length > 0;
      await db
        .insert(ownerCountries)
        .values({ id: randomUUID(), userId, country, createdAt: at, lastSeenAt: at })
        .onDuplicateKeyUpdate({ set: { lastSeenAt: at } });
    } else {
      await db
        .update(ownerCountries)
        .set({ lastSeenAt: at })
        .where(eq(ownerCountries.id, match.id));
    }
  }

  if (newDevice || newCountry) {
    await alerts.newSignIn(request, {
      userId,
      companyId: company.id,
      companyName: company.name,
      workspace: company.slug,
      at,
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? '',
      country,
      newDevice,
      newCountry,
    });
  }
}

/** When someone stops being an Owner, their devices and countries go too. */
export async function forgetSignInPlaces(db: Database, userId: string): Promise<void> {
  await db.delete(knownDevices).where(eq(knownDevices.userId, userId));
  await db.delete(ownerCountries).where(eq(ownerCountries.userId, userId));
}

/** Devices and countries unused for 400 days. */
export async function deleteStaleSignInPlaces(db: Database, now: Date): Promise<void> {
  const before = new Date(now.getTime() - deviceDays * day);
  await db.delete(knownDevices).where(lt(knownDevices.lastSeenAt, before));
  await db.delete(ownerCountries).where(lt(ownerCountries.lastSeenAt, before));
}
