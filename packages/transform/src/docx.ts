import { referenceWarnings } from './reference-warnings';
import { orderedTableRows } from '@omnory/domain';
import { richTableWarnings } from './rich-warnings';
import { hostOf, type RichMark, type RichNode } from '@omnory/domain';
import { strToU8, zipSync, type Zippable } from 'fflate';
import type { ExportContext, ExportResult, ExportWarning } from './export-types';
import { checkAborted } from './order';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const EMU_PER_PX = 9525;
const MAX_WIDTH_EMU = 5_760_000;

const NBSP = String.fromCharCode(0xa0);
const isXmlChar = (code: number) => code === 0x9 || code === 0xa || code === 0xd || code >= 0x20;

const xml = (value: string) =>
  [...value]
    .filter((char) => isXmlChar(char.charCodeAt(0)))
    .join('')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: boolean;
}

function run(text: string, style: RunStyle = {}): string {
  const props = [
    style.bold ? '<w:b/>' : '',
    style.italic ? '<w:i/>' : '',
    style.strike ? '<w:strike/>' : '',
    style.code ? '<w:rStyle w:val="InlineCode"/>' : '',
    style.link ? '<w:rStyle w:val="Hyperlink"/>' : '',
  ].join('');
  const parts = text.split('\n');
  return parts
    .map(
      (part, i) =>
        `${i > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(part)}</w:t></w:r>`,
    )
    .join('');
}

function paragraph(runs: string, style?: string, indentTwips = 0): string {
  const props = [
    style ? `<w:pStyle w:val="${style}"/>` : '',
    indentTwips ? `<w:ind w:left="${indentTwips}"/>` : '',
  ].join('');
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
}

function styleOf(marks: readonly RichMark[] = []): RunStyle {
  const has = (type: string) => marks.some((m) => m.type === type);
  return {
    bold: has('bold'),
    italic: has('italic'),
    strike: has('strike'),
    code: has('code'),
    link: has('link'),
  };
}

function inlineRuns(nodes: readonly RichNode[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        const link = node.marks?.find((m) => m.type === 'link');
        const href = String(link?.attrs?.['href'] ?? '');
        const text = node.text ?? '';
        return (
          run(text, styleOf(node.marks)) +
          (link && /^(https?:|mailto:)/i.test(href) && href !== text ? run(` (${href})`) : '')
        );
      }
      if (node.type === 'hardBreak') return '<w:r><w:br/></w:r>';
      return inlineRuns(node.content);
    })
    .join('');
}

function richBlocks(nodes: readonly RichNode[] = [], depth = 0, quote = false): string {
  const indent = depth * 360;
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'heading': {
          const level = Math.min(3, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
          return paragraph(inlineRuns(node.content), `Heading${level}`, indent);
        }
        case 'paragraph':
          return paragraph(inlineRuns(node.content), quote ? 'Quote' : undefined, indent);
        case 'blockquote':
          return richBlocks(node.content, depth, true);
        case 'codeBlock':
          return paragraph(
            run((node.content ?? []).map((c) => c.text ?? '').join('')),
            'Code',
            indent,
          );
        case 'table': {
          const rows = (node.content ?? [])
            .map(
              (row) =>
                `<w:tr>${(row.content ?? [])
                  .map(
                    (cell) =>
                      `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${cell.type === 'tableHeader' ? '<w:shd w:fill="F7F7F5"/>' : ''}</w:tcPr>${richBlocks(cell.content) || paragraph('')}</w:tc>`,
                  )
                  .join('')}</w:tr>`,
            )
            .join('');
          return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>${rows}</w:tbl>${paragraph('')}`;
        }
        case 'horizontalRule':
          return paragraph('', 'Rule', indent);
        case 'bulletList':
        case 'orderedList':
        case 'taskList': {
          const start = Number(node.attrs?.['start'] ?? 1);
          return (node.content ?? [])
            .map((item, i) => {
              const marker =
                node.type === 'orderedList'
                  ? `${start + i}.`
                  : node.type === 'taskList'
                    ? item.attrs?.['checked']
                      ? '☑'
                      : '☐'
                    : '•';
              const [first, ...rest] = item.content ?? [];
              const head = paragraph(
                run(`${marker}${NBSP}`) + inlineRuns(first?.content),
                'ListParagraph',
                indent + 360,
              );
              return head + richBlocks(rest, depth + 1, quote);
            })
            .join('');
        }
        default:
          return node.content ? richBlocks(node.content, depth, quote) : '';
      }
    })
    .join('');
}

function table(rows: readonly (readonly string[])[], header: boolean): string {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const body = rows
    .map(
      (row, r) =>
        `<w:tr>${Array.from({ length: width }, (_, c) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${paragraph(run(row[c] ?? '', { bold: header && r === 0 }))}</w:tc>`).join('')}</w:tr>`,
    )
    .join('');
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>${body}</w:tbl>${paragraph('')}`;
}

function image(rel: string, index: number, widthPx: number, heightPx: number, alt: string): string {
  let cx = Math.round(widthPx * EMU_PER_PX);
  let cy = Math.round(heightPx * EMU_PER_PX);
  if (cx > MAX_WIDTH_EMU) {
    cy = Math.round((cy * MAX_WIDTH_EMU) / cx);
    cx = MAX_WIDTH_EMU;
  }
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${index}" name="Imagem ${index}" descr="${xml(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${index}" name="image${index}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="CFD2D7"/></w:pBdr></w:pPr><w:rPr><w:i/><w:color w:val="62656D"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F6F6F4"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Rule"><w:name w:val="Rule"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="E1E3E6"/></w:pBdr></w:pPr></w:style>
<w:style w:type="character" w:styleId="InlineCode"><w:name w:val="Inline Code"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F1F1EE"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="4459C7"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="E1E3E6"/><w:left w:val="single" w:sz="4" w:color="E1E3E6"/><w:bottom w:val="single" w:sz="4" w:color="E1E3E6"/><w:right w:val="single" w:sz="4" w:color="E1E3E6"/><w:insideH w:val="single" w:sz="4" w:color="E1E3E6"/><w:insideV w:val="single" w:sz="4" w:color="E1E3E6"/></w:tblBorders></w:tblPr></w:style>
</w:styles>`;

export async function exportDocx(context: ExportContext, title: string): Promise<ExportResult> {
  const warnings: ExportWarning[] = [...richTableWarnings(context), ...referenceWarnings(context)];
  const media: Zippable = {};
  const rels: string[] = [`<Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/>`];
  const body: string[] = [];
  let imageIndex = 0;
  let skipped = 0;
  for (const [i, item] of context.items.entries()) {
    checkAborted(context.signal);
    const content = item.block.content;
    if (item.selectionText !== undefined) {
      body.push(...item.selectionText.split('\n').map((line) => paragraph(run(line))));
    } else
      switch (content.kind) {
        case 'text':
          body.push(richBlocks(content.doc.content));
          break;
        case 'code':
          if (content.filename) body.push(paragraph(run(content.filename, { bold: true })));
          body.push(paragraph(run(content.source), 'Code'));
          break;
        case 'checklist':
          if (content.title) body.push(paragraph(run(content.title), 'Heading3'));
          body.push(
            ...content.items.map((entry) =>
              paragraph(run(`${entry.done ? '☑' : '☐'}${NBSP}${entry.text}`), 'ListParagraph', 360),
            ),
          );
          break;
        case 'table':
          body.push(
            table(
              orderedTableRows(content).map((r) => r.cells),
              content.header,
            ),
          );
          break;
        case 'link':
          body.push(paragraph(run(content.title || hostOf(content.url), { bold: true })));
          body.push(paragraph(run(content.url, { link: true })));
          if (content.note) body.push(paragraph(run(content.note)));
          break;
        case 'file':
          body.push(paragraph(run(content.name, { bold: true }) + run(` · ${content.mime}`)));
          break;
        case 'image': {
          const raster = await item.asset?.loadRaster?.();
          if (!raster) {
            warnings.push({ code: 'imageOmitted', name: content.name });
            break;
          }
          imageIndex++;
          const ext = raster.mime === 'image/png' ? 'png' : 'jpeg';
          media[`word/media/image${imageIndex}.${ext}`] = [raster.bytes, { level: 0 }];
          rels.push(
            `<Relationship Id="rIdImg${imageIndex}" Type="${R}/image" Target="media/image${imageIndex}.${ext}"/>`,
          );
          body.push(
            image(
              `rIdImg${imageIndex}`,
              imageIndex,
              raster.width,
              raster.height,
              content.alt || content.name,
            ),
          );
          if (content.alt) body.push(paragraph(run(content.alt, { italic: true })));
          break;
        }
        case 'ink':
          skipped++;
          break;
        case 'unknown':
          body.push(paragraph(run(content.raw.slice(0, 20_000)), 'Code'));
          break;
      }
    if (i < context.items.length - 1) body.push(paragraph(''));
    context.onProgress?.((i + 1) / context.items.length);
  }
  if (skipped > 0) warnings.push({ code: 'nonTextSkipped', count: skipped });
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${WP}"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const files: Zippable = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ),
    'docProps/core.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(title)}</dc:title><dc:creator>Omnory</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`,
    ),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`,
    ),
    ...media,
  };
  return {
    data: zipSync(files),
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: 'docx',
    warnings,
  };
}
