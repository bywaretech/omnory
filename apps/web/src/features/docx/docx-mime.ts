export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function isDocxFile(mime: string, name: string): boolean {
  return mime === DOCX_MIME || name.toLowerCase().endsWith('.docx');
}
