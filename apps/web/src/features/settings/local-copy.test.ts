// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../../app/services';
import type * as StorageModule from '@omnory/storage';
import type { CopyFileHandle } from '@omnory/storage';
import { LocalCopy } from './local-copy';

vi.mock('@omnory/storage', async (original) => ({
  ...(await original<typeof StorageModule>()),
  savedCopyTarget: vi.fn(async () => null),
}));
vi.mock('@omnory/transform', () => ({
  createBackup: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));
vi.mock('./restore', () => ({ collectBackup: vi.fn(async () => ({})) }));
afterEach(() => {
  vi.unstubAllGlobals();
});
function setup() {
  const stream = {
    write: vi.fn(async (_data: Blob) => undefined),
    close: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
  };
  const handle: CopyFileHandle = {
    name: 'copy.omnory',
    queryPermission: vi.fn(async () => 'granted' as const),
    requestPermission: vi.fn(async () => 'granted' as const),
    createWritable: vi.fn(async () => stream),
  };
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn(async () => handle),
  });
  const services = {
    mode: {
      protected: true,
      temporary: false,
      persistent: { wrapLocalCopy: vi.fn(async () => new Uint8Array([4, 5, 6])) },
    },
    platform: { capabilities: { kind: 'web' } },
    isClosed: false,
  } as unknown as AppServices;
  const copy = new LocalCopy(services);
  return { copy, stream, handle, services };
}
describe('independent local copy lifecycle', () => {
  it('closes the new file only after encryption and preserves the previous file on write failure', async () => {
    const { copy, stream } = setup();
    await copy.connect();
    expect(copy.getStatus().phase).toBe('ready');
    expect(stream.close).toHaveBeenCalledTimes(1);
    stream.write.mockRejectedValueOnce(new Error('disk full'));
    await copy.update();
    expect(copy.getStatus().phase).toBe('error');
    expect(stream.abort).toHaveBeenCalledTimes(1);
    expect(stream.close).toHaveBeenCalledTimes(1);
    await copy.update();
    expect(copy.getStatus().phase).toBe('ready');
    await copy.stop();
  });
  it('requires protection and never prompts for permission from the automatic task', async () => {
    const { copy, handle, services, stream } = setup();
    services.mode.protected = false;
    await expect(copy.connect()).rejects.toThrow();
    services.mode.protected = true;
    vi.mocked(handle.queryPermission).mockResolvedValue('prompt');
    await copy.connect();
    expect(copy.getStatus().phase).toBe('permission');
    expect(handle.requestPermission).not.toHaveBeenCalled();
    expect(stream.write).not.toHaveBeenCalled();
    vi.mocked(handle.queryPermission).mockResolvedValue('granted');
    await copy.authorize();
    expect(copy.getStatus().phase).toBe('ready');
    await copy.stop();
  });
  it('aborts an in-flight file update when the vault closes', async () => {
    const { copy, stream, services } = setup();
    stream.write.mockImplementationOnce(async () => {
      Object.defineProperty(services, 'isClosed', { value: true });
    });
    await copy.connect();
    expect(stream.abort).toHaveBeenCalledTimes(1);
    expect(stream.close).not.toHaveBeenCalled();
    await copy.stop();
  });
});
