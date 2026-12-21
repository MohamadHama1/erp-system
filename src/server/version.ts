// The app's version, package.json's, read once at start. Exports name it in their manifest
// (SPEC-privacy §5.2). The path works from src/server in development and dist/server once built.
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };

export const appVersion: string = manifest.version;
