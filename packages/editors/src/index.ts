import { lazy } from 'react';

export { CodeView } from './CodeView';
export { detectLanguage, LANGUAGES, languageLabel, loadLanguage, looksLikeCode } from './languages';
export type { RichViewHandlers } from './rich-view';
export type { WikiCandidate, WikiSource } from './wiki-link';
export { RichTextView, toggleTaskAt } from './rich-view';
export type { CollabBinding } from './binding';
export type { CodeEditorProps } from './CodeEditor';
export type { RichTextEditorProps, ToolbarIcons, ToolbarLabels } from './RichTextEditor';

export const preloadEditors = () =>
  Promise.all([import('./CodeEditor'), import('./RichTextEditor')]).then(() => undefined);
export const CodeEditor = lazy(() => import('./CodeEditor'));
export const RichTextEditor = lazy(() => import('./RichTextEditor'));
export const loadFormatToolbar = () => import('./RichTextEditor').then((m) => m.FormatToolbar);
export const loadHtmlToDoc = () =>
  Promise.all([import('@tiptap/core'), import('./RichTextEditor')]).then(
    ([core, editor]) =>
      (html: string) =>
        core.generateJSON(html, editor.createExtensions('')),
  );
export type { FindRange, FindState } from './find';
export const loadFind = () => import('./find');
export type { Editor } from './RichTextEditor';
