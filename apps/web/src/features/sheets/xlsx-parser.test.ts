import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { columnIndex, isXlsxFile, parseXlsxBytes } from './xlsx-parser';

function workbook(sheetXml: string) {
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="r"><sheets><sheet name="Vendas &amp; Metas" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      '<sst><si><t>Produto</t></si><si><r><t>Valor </t></r><r><t>total</t></r></si></sst>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  });
}

describe('xlsx parser', () => {
  it('detects files and column refs', () => {
    expect(isXlsxFile('application/octet-stream', 'Plan.XLSX')).toBe(true);
    expect(isXlsxFile('text/csv', 'a.csv')).toBe(false);
    expect(columnIndex('A1')).toBe(0);
    expect(columnIndex('AB12')).toBe(27);
  });

  it('reads shared, inline, boolean and numeric cells with gaps', () => {
    const sheets = parseXlsxBytes(
      workbook(
        '<worksheet><sheetData>' +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
          '<row r="3"><c r="A3" t="inlineStr"><is><t>Café</t></is></c><c r="B3" t="b"><v>1</v></c><c r="C3"><v>0.30000000000000004</v></c></row>' +
          '</sheetData></worksheet>',
      ),
    );
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.name).toBe('Vendas & Metas');
    expect(sheets[0]!.rows).toEqual([
      ['Produto', '', 'Valor total'],
      ['', '', ''],
      ['Café', 'TRUE', '0.3'],
    ]);
  });

  it('rejects archives without a workbook', () => {
    expect(() => parseXlsxBytes(zipSync({ 'a.txt': strToU8('x') }))).toThrow();
  });
});
