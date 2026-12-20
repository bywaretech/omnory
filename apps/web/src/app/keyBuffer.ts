import { tr } from './tr';
import { useI18nStore } from '../i18n';
type Sink = (text: string) => void;

let buffer = '';
let sink: Sink | null = null;
let proxy: HTMLTextAreaElement | null = null;
useI18nStore.subscribe(() => proxy?.setAttribute('aria-label', tr('tools.newBlockText')));

let onEscape: ((pending: string) => void) | null = null;

function apply(current: string, key: string): string {
  if (key === 'Backspace') return current.slice(0, -1);
  if (key === 'Enter') return `${current}\n`;
  return current + key;
}

function captureField(): HTMLTextAreaElement | null {
  if (typeof document === 'undefined') return null;
  if (proxy?.isConnected) return proxy;
  proxy = document.createElement('textarea');
  proxy.className = 'key-capture';
  proxy.setAttribute('aria-label', tr('tools.newBlockText'));
  proxy.tabIndex = -1;
  proxy.addEventListener('input', (event) => {
    if ((event as InputEvent).isComposing || !proxy?.value) return;
    const text = proxy.value;
    proxy.value = '';
    if (sink) sink(text);
    else buffer += text;
  });
  proxy.addEventListener('compositionend', () => {
    if (!proxy?.value) return;
    const text = proxy.value;
    proxy.value = '';
    if (sink) sink(text);
    else buffer += text;
  });
  proxy.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    const exit = onEscape;
    onEscape = null;
    const pending = keyBuffer.takePending();
    proxy?.blur();
    exit?.(pending);
  });
  document.body.append(proxy);
  return proxy;
}

function drain(): string {
  const captured = proxy?.value ?? '';
  if (proxy) proxy.value = '';
  const pending = buffer + captured;
  buffer = '';
  return pending;
}

export const keyBuffer = {
  push(key: string): void {
    if (sink && key !== 'Backspace') sink(key === 'Enter' ? '\n' : key);
    else buffer = apply(buffer, key);
  },
  capture(escape: (pending: string) => void): void {
    const field = captureField();
    if (!field) return;
    field.value = '';
    onEscape = escape;
    field.focus({ preventScroll: true });
  },
  attach(next: Sink): () => void {
    sink = next;
    onEscape = null;
    const pending = drain();
    if (pending) next(pending);
    return () => {
      if (sink === next) sink = null;
    };
  },
  takePending(): string {
    return sink ? '' : drain();
  },
  clear(): void {
    buffer = '';
    onEscape = null;
    if (!proxy) return;
    proxy.value = '';
    if (document.activeElement === proxy) proxy.blur();
  },
};
