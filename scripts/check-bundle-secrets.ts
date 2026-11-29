// `pnpm check:bundle` (SPEC-platform §9 step 8, SEC-1, SEC-3): after `pnpm build`, checks that no
// secret value from the environment appears in dist/client, and that the build holds no source
// maps or env files. It reports variable names and file paths, never the values.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Secret = [name: string, value: string];

/** Variables whose names mark them as secrets and that hold a real value (12+ characters). */
export function secretsFrom(env: Record<string, string | undefined>): Secret[] {
  return Object.entries(env)
    .filter(
      (entry): entry is Secret =>
        /(SECRET|PASSWORD|TOKEN|PRIVATE|_KEY)$/i.test(entry[0]) && (entry[1]?.length ?? 0) >= 12,
    )
    .sort(([a], [b]) => a.localeCompare(b));
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

export function checkBundle(
  buildDir: string,
  secrets: readonly Secret[],
): { problems: string[]; filesScanned: number } {
  if (!existsSync(buildDir))
    return { problems: ['no build found: run pnpm build first'], filesScanned: 0 };
  const problems: string[] = [];
  const files = filesUnder(buildDir);
  for (const file of files) {
    const name = relative(buildDir, file).replaceAll('\\', '/');
    const content = readFileSync(file).toString('latin1');
    for (const [secret, value] of secrets) {
      if (content.includes(value)) problems.push(`${secret} appears in ${name}`);
    }
    if (name.endsWith('.map')) problems.push(`the build contains a source map: ${name}`);
    if (/(^|\/)\.env/.test(name)) problems.push(`the build contains an env file: ${name}`);
  }
  return { problems, filesScanned: files.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const secrets = secretsFrom(process.env);
  const { problems, filesScanned } = checkBundle(resolve('dist/client'), secrets);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    process.exit(1);
  }
  console.log(`✓ ${filesScanned} files in dist/client checked against ${secrets.length} secrets.`);
}
