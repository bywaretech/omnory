// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keyBuffer } from './keyBuffer';

afterEach(() => keyBuffer.clear());

describe('key buffer', () => {
  it('keeps keystrokes typed before the editor mounts and hands them over once', () => {
    for (const key of ['O', 'i', 'Backspace', 'l', 'á', 'Enter', 'x']) keyBuffer.push(key);
    const sink = vi.fn();
    const detach = keyBuffer.attach(sink);
    expect(sink).toHaveBeenCalledWith('Olá\nx');
    keyBuffer.push('!');
    expect(sink).toHaveBeenLastCalledWith('!');
    expect(keyBuffer.takePending()).toBe('');
    detach();
  });

  it('lets an early exit take the pending text so it can be saved without an editor', () => {
    for (const key of ['P', 'l', 'a', 'n', 'o']) keyBuffer.push(key);
    expect(keyBuffer.takePending()).toBe('Plano');
    expect(keyBuffer.takePending()).toBe('');
  });
});

describe('key capture field', () => {
  it('hands composed text typed into the capture field to the editor, then to an early exit', () => {
    document.body.innerHTML = '';
    const exit = vi.fn();
    keyBuffer.capture(exit);
    const field = document.querySelector<HTMLTextAreaElement>('.key-capture')!;
    expect(document.activeElement).toBe(field);
    field.value = 'Ação';
    field.dispatchEvent(new Event('input'));
    keyBuffer.push(' ');
    field.value = 'rápida';
    field.dispatchEvent(new Event('input'));
    const sink = vi.fn();
    const detach = keyBuffer.attach(sink);
    expect(sink).toHaveBeenCalledWith('Ação rápida');
    detach();
    keyBuffer.capture(exit);
    field.value = 'ç';
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(exit).toHaveBeenCalledWith('ç');
  });
});
