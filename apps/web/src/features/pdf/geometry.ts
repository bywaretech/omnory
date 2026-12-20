export const PDF_LIMITS = {
  sourceBytes: 128 * 1024 * 1024,
  pixels: 4_000_000,
  imagePixels: 64_000_000,
  side: 4096,
  textItems: 12000,
  textCharacters: 300_000,
} as const;
export function pdfPagePlan(
  width: number,
  height: number,
  available: number,
  zoom: 'fit' | number,
  pixelRatio: number,
) {
  if (
    ![width, height].every((v) => Number.isFinite(v) && v > 0 && v <= 100_000) ||
    width * height > 1_000_000_000
  )
    throw new Error('invalid PDF dimensions');
  const cssScale = Math.min(
    zoom === 'fit' ? Math.max(160, available - 32) / width : ((zoom / 100) * 96) / 72,
    8192 / Math.max(width, height),
    Math.sqrt(64_000_000 / (width * height)),
  );
  const renderScale = Math.min(
    cssScale * Math.max(1, Math.min(2, pixelRatio || 1)),
    PDF_LIMITS.side / Math.max(width, height),
    Math.sqrt(PDF_LIMITS.pixels / (width * height)),
  );
  return {
    cssScale,
    renderScale,
    width: width * cssScale,
    height: height * cssScale,
    limited: renderScale + 0.001 < cssScale * Math.max(1, Math.min(2, pixelRatio || 1)),
  };
}
