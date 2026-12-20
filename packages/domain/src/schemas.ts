import { miniAppMetadataSchema } from './miniapps';
import { MAX_BLOCK_REFERENCES } from './references';
import { z } from 'zod/mini';
import type { BlockContent } from './content';
import type { AssetId, BlockId, ConnectorId, GroupId, RevisionId } from './ids';
import type { AssetMeta, Block, Connector, Placement, Revision } from './model';
import { COLOR_TAGS } from './model';
import type { RichNode } from './rich-text';

z.config({ jitless: true });

const MAX_TEXT = 10_000_000;
const text = (max: number) => z.string().check(z.maxLength(max));
const bounded = (min: number, max: number) => z.number().check(z.gte(min), z.lte(max));
const orNull = <T extends z.ZodMiniType>(schema: T) =>
  z.pipe(
    z.optional(z.nullable(schema)),
    z.transform((v: z.output<T> | null | undefined) => v ?? null),
  );
const uuid = z
  .string()
  .check(z.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/));
const blockId = z.pipe(
  uuid,
  z.transform((v) => v as BlockId),
);
const assetId = z.pipe(
  uuid,
  z.transform((v) => v as AssetId),
);
const finite = z.number();
const positive = z.number().check(z.positive());
const timestamp = z.int().check(z.nonnegative());
const unit = bounded(0, 1);
const sha256 = z.string().check(z.regex(/^[0-9a-f]{64}$/));
const attrs = z.optional(z.record(z.string(), z.unknown()));

export const richNodeSchema: z.ZodMiniType<RichNode> = z.lazy(() =>
  z.object({
    type: z.string().check(z.minLength(1), z.maxLength(64)),
    attrs,
    content: z.optional(z.array(richNodeSchema).check(z.maxLength(100_000))),
    text: z.optional(text(MAX_TEXT)),
    marks: z.optional(z.array(z.object({ type: text(64), attrs })).check(z.maxLength(32))),
  }),
);

const inkColor = z.enum(['ink', 'accent', 'red', 'green', 'amber']);

const imageAnnotationSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(64)),
  kind: z.enum(['highlight', 'arrow', 'text', 'blur', 'shape', 'ocr']),
  x: unit,
  y: unit,
  w: z.optional(unit),
  h: z.optional(unit),
  x2: z.optional(unit),
  y2: z.optional(unit),
  shape: z.optional(z.enum(['rect', 'ellipse'])),
  curved: z.optional(z.boolean()),
  text: z.optional(text(500)),
  ocrText: z.optional(text(10_000)),
  label: z.optional(text(120)),
  color: z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/)),
  opacity: bounded(0.05, 1),
  thickness: bounded(1, 40),
  fill: z.optional(z.boolean()),
  rounded: z.optional(z.boolean()),
  shadow: z.optional(z.boolean()),
  visible: z.boolean(),
});

const cropSchema = z
  .object({
    x: unit,
    y: unit,
    w: unit.check(z.positive()),
    h: unit.check(z.positive()),
  })
  .check(z.refine((c) => c.x + c.w <= 1.0001 && c.y + c.h <= 1.0001));

const pdfSchema = z
  .object({
    pages: z.int().check(z.positive(), z.lte(2147483647)),
    indexedPages: z.int().check(z.gte(0), z.lte(400)),
    ocrPages: z.array(z.int().check(z.positive(), z.lte(400))).check(z.maxLength(40)),
  })
  .check(
    z.refine(
      (p) =>
        p.indexedPages <= p.pages &&
        p.ocrPages.every((n) => n <= p.indexedPages) &&
        new Set(p.ocrPages).size === p.ocrPages.length,
    ),
  );

export const contentSchema: z.ZodMiniType<BlockContent> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    presentation: z.optional(z.literal('writer')),
    doc: richNodeSchema,
  }),
  z.object({
    kind: z.literal('code'),
    miniApp: z.optional(miniAppMetadataSchema),
    language: text(32),
    source: text(MAX_TEXT),
    lineNumbers: z.boolean(),
    filename: z.nullable(text(255)),
  }),
  z.object({
    kind: z.literal('image'),
    assetId,
    name: text(255),
    mime: text(128),
    alt: text(10_000),
    width: finite.check(z.nonnegative()),
    height: finite.check(z.nonnegative()),
    ocr: orNull(text(1_000_000)),
    crop: orNull(cropSchema),
    annotations: z.optional(z.array(imageAnnotationSchema).check(z.maxLength(200))),
  }),
  z.object({
    kind: z.literal('file'),
    assetId,
    name: text(255),
    mime: text(128),
    size: z.int().check(z.nonnegative()),
    sha256,
    text: orNull(text(MAX_TEXT)),
    preview: orNull(assetId),
    pdf: z.optional(pdfSchema),
  }),
  z.object({
    kind: z.literal('link'),
    presentation: z.optional(z.enum(['link', 'video'])),
    url: text(8192),
    title: text(1000),
    note: text(100_000),
  }),
  z.object({
    kind: z.literal('checklist'),
    title: text(1000),
    items: z
      .array(z.object({ id: text(64), text: text(10_000), done: z.boolean() }))
      .check(z.maxLength(10_000)),
  }),
  z.object({
    kind: z.literal('table'),
    sort: z.optional(
      z.nullable(
        z.object({
          column: z.int().check(z.gte(0), z.lte(511)),
          direction: z.enum(['asc', 'desc']),
          mode: z.enum(['text', 'number']),
          locale: z.enum(['pt-BR', 'en-US']),
        }),
      ),
    ),
    header: z.boolean(),
    rows: z.array(z.array(text(100_000)).check(z.maxLength(512))).check(z.maxLength(100_000)),
  }),
  z.object({
    kind: z.literal('ink'),
    strokes: z
      .array(
        z.object({
          points: z.array(finite).check(z.maxLength(200_000)),
          width: positive,
          color: inkColor,
        }),
      )
      .check(z.maxLength(10_000)),
    texts: z.optional(
      z
        .array(
          z.object({
            id: z.string().check(z.minLength(1), z.maxLength(64)),
            x: finite,
            y: finite,
            text: text(2000),
            size: bounded(6, 400),
            color: inkColor,
          }),
        )
        .check(z.maxLength(2000)),
    ),
    background: z.optional(z.enum(['plain', 'dots', 'grid', 'lines'])),
  }),
  z.object({
    kind: z.literal('frame'),
    title: text(200),
    auto: z.optional(z.boolean()),
  }),
  z.object({
    kind: z.literal('unknown'),
    originalKind: text(64),
    raw: text(MAX_TEXT),
  }),
]) as unknown as z.ZodMiniType<BlockContent>;

export const referenceIdsSchema = z.array(blockId).check(
  z.maxLength(MAX_BLOCK_REFERENCES),
  z.refine((ids) => new Set(ids).size === ids.length),
);

export const blockSchema: z.ZodMiniType<Block> = z
  .object({
    id: blockId,
    content: contentSchema,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: z.nullable(timestamp),
    locked: z.boolean(),
    color: z.nullable(z.enum(COLOR_TAGS as [string, ...string[]])),
    references: z.optional(referenceIdsSchema),
    pinned: z.optional(z.boolean()),
    dueAt: z.optional(z.nullable(timestamp)),
    remind: z.optional(z.boolean()),
  })
  .check(
    z.refine((block) => !block.references?.includes(block.id)),
  ) as unknown as z.ZodMiniType<Block>;

export const placementSchema: z.ZodMiniType<Placement> = z.object({
  id: blockId,
  view: text(64),
  x: finite,
  y: finite,
  w: positive,
  h: positive,
  z: finite,
  group: z.pipe(
    z.nullable(uuid),
    z.transform((v) => v as GroupId | null),
  ),
  autoHeight: z.boolean(),
  collapsed: z.pipe(
    z.optional(z.boolean()),
    z.transform((v) => v ?? false),
  ),
  minH: orNull(positive),
}) as unknown as z.ZodMiniType<Placement>;

export const connectorSchema: z.ZodMiniType<Connector> = z.object({
  id: z.pipe(
    uuid,
    z.transform((v) => v as ConnectorId),
  ),
  from: blockId,
  to: blockId,
  label: text(1000),
  end: z.enum(['none', 'arrow']),
  createdAt: timestamp,
}) as unknown as z.ZodMiniType<Connector>;

export const assetMetaSchema: z.ZodMiniType<AssetMeta> = z.object({
  id: assetId,
  sha256,
  size: z.int().check(z.nonnegative()),
  mime: text(128),
  name: text(255),
  createdAt: timestamp,
}) as unknown as z.ZodMiniType<AssetMeta>;

export const revisionSchema: z.ZodMiniType<Revision> = z.object({
  id: z.pipe(
    uuid,
    z.transform((v) => v as RevisionId),
  ),
  blockId,
  content: contentSchema,
  createdAt: timestamp,
}) as unknown as z.ZodMiniType<Revision>;

export const cameraSchema = z.object({
  x: finite,
  y: finite,
  zoom: positive,
});
