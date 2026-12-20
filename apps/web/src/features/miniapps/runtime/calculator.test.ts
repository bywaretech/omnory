import { beforeEach } from 'vitest';
import { useI18nStore } from '../../../i18n';
beforeEach(() => useI18nStore.setState({ locale: 'pt-BR' }));
import { describe, expect, it } from 'vitest';
import {
  type CalcKey,
  type CalcState,
  displayExpression,
  displayNumber,
  evaluateExpression,
  keyFromEvent,
  press,
} from './calculator';

const type = (keys: CalcKey[], from: CalcState = { expression: '', evaluated: false }) =>
  keys.reduce(press, from);

describe('calculator', () => {
  it('builds and evaluates expressions with operator precedence and live preview', () => {
    const state = type(['1', '2', '+', '3', '*', '2']);
    expect(state.expression).toBe('12+3*2');
    expect(evaluateExpression(state.expression)).toEqual({ ok: true, value: 18 });
    expect(evaluateExpression('12+')).toEqual({ ok: true, value: 12 });
    expect(type(['=']).expression).toBe('');
    expect(type(['7', '/', '0', '='])).toEqual({ expression: '7/0', evaluated: false });
    expect(evaluateExpression('7/0')).toEqual({ ok: false, error: 'Não dá para dividir por zero' });
  });

  it('replaces operators, guards decimals, avoids leading zeros and fixes float noise', () => {
    expect(type(['5', '+', '*']).expression).toBe('5*');
    expect(type(['.', '5', '.', '2']).expression).toBe('0.52');
    expect(type(['0', '0', '7']).expression).toBe('7');
    expect(type(['0', '.', '1', '+', '0', '.', '2', '=']).expression).toBe('0.3');
  });

  it('continues from a result or starts fresh after equals', () => {
    const done = type(['2', '*', '8', '=']);
    expect(done).toEqual({ expression: '16', evaluated: true });
    expect(press(done, '+').expression).toBe('16+');
    expect(press(done, '4').expression).toBe('4');
    expect(press(done, 'back').expression).toBe('');
  });

  it('toggles sign and percent of the last number only', () => {
    expect(type(['5', '0', '+', '2', 'sign']).expression).toBe('50+-2');
    expect(type(['5', '0', '+', '2', 'sign', 'sign']).expression).toBe('50+2');
    expect(type(['2', '0', '0', '*', '1', '5', '%']).expression).toBe('200*0.15');
    expect(evaluateExpression('200*0.15')).toEqual({ ok: true, value: 30 });
  });

  it('formats like a Brazilian calculator', () => {
    expect(displayExpression('1234.5*-3')).toBe('1.234,5 × −3');
    expect(displayExpression('10/4-1')).toBe('10 ÷ 4 − 1');
    expect(displayNumber(1234567.891)).toBe('1.234.567,891');
    expect(displayNumber(1e16)).toBe('1e+16');
  });

  it('maps the physical keyboard without hijacking shortcuts', () => {
    expect(keyFromEvent({ key: ',', metaKey: false, ctrlKey: false, altKey: false })).toBe('.');
    expect(keyFromEvent({ key: 'Enter', metaKey: false, ctrlKey: false, altKey: false })).toBe('=');
    expect(keyFromEvent({ key: 'c', metaKey: true, ctrlKey: false, altKey: false })).toBeNull();
    expect(
      keyFromEvent({ key: 'Escape', metaKey: false, ctrlKey: false, altKey: false }),
    ).toBeNull();
  });
});
