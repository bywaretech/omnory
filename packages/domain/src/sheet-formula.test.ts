import { describe, expect, it } from 'vitest';
import { evaluateCell, evaluateSheet } from './miniapps';
import { columnIndex, columnLetters } from './sheet-formula';

const grid = [
  ['Produto', 'Preço', 'Qtd', 'Status'],
  ['Café', '12.5', '2', 'pago'],
  ['Chá', '8', '5', 'aberto'],
  ['Pão', '3', '10', 'pago'],
  ['', '', '', ''],
];
const run = (formula: string) => {
  const cells = grid.map((row) => [...row]);
  cells[4]![0] = formula;
  return evaluateCell(cells, 4, 0);
};

describe('sheet formulas', () => {
  it('follows spreadsheet precedence and operators', () => {
    expect(run('=1+2*3')).toBe('7');
    expect(run('=(1+2)*3')).toBe('9');
    expect(run('=2^3^2')).toBe('512');
    expect(run('=-2^2')).toBe('4');
    expect(run('=50%*B2')).toBe('6.25');
    expect(run('=0.1+0.2')).toBe('0.3');
    expect(run('=B2>B3')).toBe('TRUE');
    expect(run('=A2="café"')).toBe('TRUE');
    expect(run('=A2&" x"&C2')).toBe('Café x2');
    expect(run('=B3<>8')).toBe('FALSE');
  });

  it('supports Portuguese and English function names', () => {
    expect(run('=SOMA(B2:B4)')).toBe('23.5');
    expect(run('=sum(b2:b4;10)')).toBe('33.5');
    expect(run('=MÉDIA(C2:C4)')).toBe('5.66666666666667');
    expect(run('=SE(B2>10;"caro";"barato")')).toBe('caro');
    expect(run('=IF(B3>10,"caro","barato")')).toBe('barato');
    expect(run('=SE(FALSO;1/0;7)')).toBe('7');
    expect(run('=SEERRO(1/0;"—")')).toBe('—');
    expect(run('=E(B2>1;C2>1)')).toBe('TRUE');
    expect(run('=OU(B2>100;C2>100)')).toBe('FALSE');
    expect(run('=NÃO(VERDADEIRO)')).toBe('FALSE');
    expect(run('=ARRED(2.345;2)')).toBe('2.35');
    expect(run('=ARRED(-2.5)')).toBe('-3');
    expect(run('=ABS(-4)+RAIZ(9)+POTÊNCIA(2;3)+RESTO(-7;3)+INT(-1.5)')).toBe('15');
    expect(run('=CONCATENAR(A2;" e ";A3)')).toBe('Café e Chá');
    expect(run('=MAIÚSCULA(A3)&MINÚSCULA("X")&NÚM.CARACT(A4)')).toBe('CHÁx3');
    expect(run('=ARRUMAR("  a   b ")')).toBe('a b');
    expect(run('=CONT.VALORES(A1:A4)')).toBe('4');
    expect(run('=CONT(A1:C4)')).toBe('6');
  });

  it('looks up and aggregates with criteria', () => {
    expect(run('=PROCV("chá";A2:C4;2;FALSO)')).toBe('8');
    expect(run('=VLOOKUP("Pão",A2:C4,3,FALSE)')).toBe('10');
    expect(() => run('=PROCV("Bolo";A2:C4;2;FALSO)')).toThrow(/not found/i);
    expect(run('=PROCV(9;C2:D4;2)')).toBe('aberto');
    expect(run('=SOMASE(D2:D4;"pago";B2:B4)')).toBe('15.5');
    expect(run('=CONT.SE(B2:B4;">5")')).toBe('2');
    expect(run('=CONT.SE(D2:D4;"<>pago")')).toBe('1');
    expect(run('=SUMIF(C2:C4,">=5")')).toBe('15');
  });

  it('reports precise errors', () => {
    expect(() => run('=B2/0')).toThrow(/zero/i);
    expect(() => run('=A2+1')).toThrow(/numeric/i);
    expect(() => run('=NADA(1)')).toThrow(/unknown function/i);
    expect(() => run('=SOMA(A1:A2')).toThrow(/invalid/i);
    expect(() => run('=B999')).toThrow(/invalid cell/i);
    expect(() => run('="aberto')).toThrow(/invalid/i);
    expect(() => run('=A5')).toThrow(/circular/i);
    expect(run('=A2')).toBe('Café');
    expect(run('=D5')).toBe('');
  });

  it('addresses columns beyond Z and evaluates whole sheets', () => {
    expect(columnLetters(0)).toBe('A');
    expect(columnLetters(25)).toBe('Z');
    expect(columnLetters(26)).toBe('AA');
    expect(columnLetters(51)).toBe('AZ');
    expect(columnIndex('ab')).toBe(27);
    const wide = [Array.from({ length: 52 }, (_, i) => String(i + 1))];
    wide[0]![51] = '=SOMA(A1:AY1)+AA1';
    expect(evaluateSheet(wide)[0]![51]).toBe(String((51 * 52) / 2 + 27));
    const errors = evaluateSheet([['=1/0', '=A1+1', '3']]);
    expect(errors[0]![0]).toBeInstanceOf(Error);
    expect(errors[0]![1]).toBeInstanceOf(Error);
    expect(errors[0]![2]).toBe('3');
  });
});
