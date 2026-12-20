import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const web = join(root, 'apps/web');
const require = createRequire(join(web, 'package.json'));
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
const target = join(web, 'public/ocr');

const files = [
  [join(pkgDir('tesseract.js'), 'dist/worker.min.js'), 'worker.min.js'],
  ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((variant) => [
    join(pkgDir('tesseract.js-core'), `tesseract-core-${variant}.wasm.js`),
    `core/tesseract-core-${variant}.wasm.js`,
  ]),
  ...['por', 'eng'].map((lang) => [
    join(pkgDir(`@tesseract.js-data/${lang}`), `4.0.0_best_int/${lang}.traineddata.gz`),
    `lang/${lang}.traineddata.gz`,
  ]),
];

for (const [from, to] of files) {
  const destination = join(target, to);
  mkdirSync(dirname(destination), { recursive: true });
  if (!existsSync(from)) throw new Error(`missing OCR asset: ${from}`);
  copyFileSync(from, destination);
}
console.log(`OCR assets copied to ${target}`);
