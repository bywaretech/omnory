import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const web = join(root, 'apps/web');
const target = join(web, 'public/semantic');
export const MODELS = {
  semantic: [
    {
      model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
      revision: '2c4055b12046f11709e9df2c122e59ffbdc2f900',
      files: {
        'config.json': '05b570bff786faa5c4604152aa16f19f77ed6dfc31e47dd0f3dd987078693ac7',
        'tokenizer_config.json': '3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2',
        'special_tokens_map.json':
          '06e405a36dfe4b9604f484f6a1e619af1a7f7d09e34a8555eb0b77b66318067f',
        'tokenizer.json': 'b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441',
        'onnx/model_quantized.onnx':
          '66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc',
      },
    },
  ],
  visual: [
    {
      model: 'sentence-transformers/clip-ViT-B-32-multilingual-v1',
      revision: '58edf8cada9e398793dca955574a48cbb7f18be2',
      files: {
        'config.json': 'edc12f518bfc445dedfe8a7c58374ea659525e0b6e67814686bd6cd57f90f8b3',
        'tokenizer_config.json': '8f66d0ad85be46afc77e0bbf48312cff326ddb9e7290926df96a8228d69a814e',
        'special_tokens_map.json':
          '303df45a03609e4ead04bc3dc1536d0ab19b5358db685b6f3da123d05ec200e3',
        'tokenizer.json': '5b4e1a8171c81dfd666ae40265b9530c6e0b3d53923fe8ac493dcc84229adf81',
        'onnx/model_quint8_avx2.onnx':
          'fbc8fbeaa5237d96bd1bf430057c70d34de8334a463e933a5faa305f6caeed9c',
        '2_Dense/model.safetensors':
          'd12568dc7300970a4d3dbb49068ad16cd89b99840b74b026f8e48071e9414f74',
      },
    },
    {
      model: 'Xenova/clip-vit-base-patch32',
      revision: '6b7c523703ae26e39be4b03774966f8571c7f523',
      files: {
        'config.json': '493ef57ff783e42d1530c91b53469b7fdf8db8a9c1408e86998fcb7899a4f495',
        'preprocessor_config.json':
          '6f638fb9401a6d6296feff533ee7efe657b787c49f954f82f5906b36ef2a1b1f',
        'onnx/vision_model_quantized.onnx':
          '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
      },
    },
  ],
};
const ORT = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function copyRuntime() {
  const require = createRequire(
    createRequire(join(web, 'package.json')).resolve('@huggingface/transformers'),
  );
  const dist = join(dirname(require.resolve('onnxruntime-web')), '.');
  mkdirSync(join(target, 'ort'), { recursive: true });
  for (const file of ORT) copyFileSync(join(dist, file), join(target, 'ort', file));
}

async function fetchModel({ model: MODEL, revision: REVISION, files: FILES }) {
  for (const [file, expected] of Object.entries(FILES)) {
    const destination = join(target, 'models', MODEL, file);
    if (existsSync(destination) && sha256(readFileSync(destination)) === expected) continue;
    const url = `https://huggingface.co/${MODEL}/resolve/${REVISION}/${file}`;
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok) throw new Error(`download failed (${response.status}): ${file}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== expected) throw new Error(`checksum mismatch: ${file}`);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(`${destination}.part`, bytes);
    renameSync(`${destination}.part`, destination);
    console.log(`verified ${file} (${(bytes.length / 1e6).toFixed(1)} MB)`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv.find((arg) => arg.startsWith('--only='))?.slice(7);
  const groups = only ? only.split(',') : Object.keys(MODELS);
  if (groups.some((group) => !(group in MODELS))) {
    console.error(`unknown model group; use --only=${Object.keys(MODELS).join(',')}`);
    process.exit(1);
  }
  if (!process.argv.includes('--yes')) {
    console.log(
      'This downloads pinned, checksum-verified models from huggingface.co into apps/web/public/semantic ' +
        'so the app can serve them from its own origin:\n' +
        '  semantic  paraphrase-multilingual-MiniLM-L12-v2 (~135 MB, Apache-2.0)\n' +
        '  visual    CLIP multilingual text (~137 MB, Apache-2.0) + CLIP ViT-B/32 vision (~89 MB, MIT)\n' +
        'plus the ~27 MB ONNX Runtime from node_modules.\n' +
        'Re-run with --yes to consent (optionally --only=semantic or --only=visual).',
    );
    process.exit(1);
  }
  copyRuntime();
  for (const group of groups) for (const entry of MODELS[group]) await fetchModel(entry);
  console.log(`models ready in ${target}`);
}
