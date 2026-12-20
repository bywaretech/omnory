import { format, resolveConfig } from 'prettier';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const npm = JSON.parse(
  execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    encoding: 'utf8',
    maxBuffer: 30e6,
  }),
);
const cargo = JSON.parse(
  execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], {
    encoding: 'utf8',
    maxBuffer: 30e6,
  }),
);
function notices(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (f) => f.isFile() && /^(licen[sc]e|copying|copyright|notice|ofl)([.\-_]|$)/i.test(f.name),
    )
    .map((f) => ({ file: f.name }));
}
function url(value) {
  const raw = typeof value === 'string' ? value : value?.url;
  if (!raw) return '';
  return raw
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/\.git$/, '');
}
const packages = Object.values(npm)
  .flat()
  .flatMap((p) =>
    p.paths.map((dir) => {
      const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      return {
        ecosystem: 'npm',
        name: meta.name,
        version: meta.version,
        license: p.license,
        repository: url(meta.repository) || url(meta.homepage),
        notices: notices(dir),
      };
    }),
  );
for (const p of cargo.packages.filter((p) => p.source)) {
  const dir = dirname(p.manifest_path);
  const files = notices(dir);
  if (
    p.license_file &&
    existsSync(join(dir, p.license_file)) &&
    !files.some((f) => f.file === p.license_file)
  )
    files.push({ file: p.license_file });
  packages.push({
    ecosystem: 'cargo',
    name: p.name,
    version: p.version,
    license: p.license || 'SEE LICENSE FILE',
    repository: url(p.repository),
    notices: files,
  });
}
const unique = [
  ...new Map(packages.map((p) => [`${p.ecosystem}:${p.name}@${p.version}`, p])).values(),
].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const report = {
  scope:
    'Production npm dependency graph (including optional/server dependencies) and Cargo resolved graph (including build/target dependencies). Superset of shipped code; model weights and OS codecs require separate review.',
  packages: unique.map(({ notices, ...p }) => ({
    ...p,
    licenseUrl: notices.length
      ? p.ecosystem === 'npm'
        ? `https://unpkg.com/${p.name}@${p.version}/${encodeURIComponent(notices[0].file)}`
        : `https://docs.rs/crate/${p.name}/${p.version}/source/${encodeURIComponent(notices[0].file)}`
      : `https://spdx.org/licenses/${encodeURIComponent(p.license.match(/(?:Apache-2\.0|MIT|MPL-2\.0|BSD-3-Clause|OFL-1\.1|ISC)/)?.[0] ?? '')}.html`,
    noticeFiles: notices.map((n) => n.file),
  })),
  reviewRequired: unique
    .filter((p) => !p.notices.length || /unknown|unlicensed/i.test(p.license))
    .map((p) => `${p.ecosystem}:${p.name}@${p.version}`),
};
mkdirSync('apps/web/public/legal', { recursive: true });
writeFileSync(
  'apps/web/public/legal/third-party.json',
  await format(JSON.stringify(report), {
    ...(await resolveConfig('docs/third-party-inventory.json')),
    parser: 'json',
  }),
);
writeFileSync(
  'docs/third-party-inventory.json',
  JSON.stringify(
    {
      ...report,
    },
    null,
    2,
  ) + '\n',
);
console.log(`${unique.length} dependencies; ${report.reviewRequired.length} require notice review`);

for (const file of ['apps/web/public/legal/third-party.json', 'docs/third-party-inventory.json']) {
  writeFileSync(
    file,
    await format(readFileSync(file, 'utf8'), {
      ...(await resolveConfig('docs/third-party-inventory.json')),
      parser: 'json',
    }),
  );
}
