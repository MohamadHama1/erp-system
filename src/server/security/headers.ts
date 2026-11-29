// Security headers on every response (SPEC-platform §5.1, HDR-1, HDR-2).
// The CSP has no nonce: the app has no inline scripts, so `script-src 'self'` is enough.
import fastifyHelmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';

export const permissionsPolicy = 'camera=(), microphone=(), geolocation=(), payment=()';

export async function registerSecurityHeaders(app: FastifyInstance): Promise<void> {
  await app.register(fastifyHelmet, {
    global: true,
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    // Sent everywhere: browsers ignore HSTS over plain HTTP, so local development isn't affected.
    // `preload` waits until the final domain is set (HDR-1).
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true, preload: false },
    xFrameOptions: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    crossOriginEmbedderPolicy: false,
  });

  // Helmet doesn't set Permissions-Policy, so it's added here.
  app.addHook('onRequest', (_request, reply, done) => {
    void reply.header('permissions-policy', permissionsPolicy);
    done();
  });
}
