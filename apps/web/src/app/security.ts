import DOMPurify from 'dompurify';

interface TrustedTypePolicyFactoryLike {
  createPolicy: (
    name: string,
    rules: { createHTML?: (input: string) => string; createScriptURL?: (input: string) => string },
  ) => unknown;
  defaultPolicy?: unknown;
}

export function installTrustedTypesPolicy(): void {
  const factory = (globalThis as { trustedTypes?: TrustedTypePolicyFactoryLike }).trustedTypes;
  if (!factory || factory.defaultPolicy) return;
  try {
    factory.createPolicy('default', {
      createHTML: (input) => DOMPurify.sanitize(input, { RETURN_TRUSTED_TYPE: false }) as string,
      createScriptURL: (input) => {
        const url = new URL(input, location.href);
        if (url.origin !== location.origin) throw new TypeError('blocked script url');
        return url.toString();
      },
    });
  } catch {
    /* policy already defined by the host */
  }
}
