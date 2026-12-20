import { type Locale, loadLocale, translate } from '../../i18n/core';
import { transformPdf } from './pdf-job';
self.onmessage = async (
  event: MessageEvent<{ inputs: Uint8Array[]; ranges: string; rotation: number; locale: Locale }>,
) => {
  const locale = event.data.locale;
  const tr = (key: Parameters<typeof translate>[1]) => translate(locale, key);
  try {
    await loadLocale(locale);
    const data = await transformPdf(
      event.data.inputs,
      event.data.ranges,
      event.data.rotation,
      event.data.locale,
    );
    self.postMessage({ data }, { transfer: [data.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : tr('tools.couldNotProcessThePdf'),
    });
  }
};
