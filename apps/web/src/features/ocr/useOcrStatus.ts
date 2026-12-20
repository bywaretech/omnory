import { useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import type { OcrStatus } from './ocr';

const IDLE: OcrStatus = { pending: 0, current: null, unavailable: false };
const noop = () => () => undefined;

export function useOcrStatus(): OcrStatus {
  const { ocr } = useServices();
  return useSyncExternalStore(ocr?.subscribe ?? noop, ocr ? ocr.getStatus : () => IDLE);
}
