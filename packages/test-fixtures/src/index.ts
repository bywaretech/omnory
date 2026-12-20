import {
  type Block,
  type BlockContent,
  CANVAS_VIEW,
  docFromPlainText,
  newBlockId,
  type Placement,
} from '@omnory/domain';

export function textContent(text: string): BlockContent {
  return { kind: 'text', doc: docFromPlainText(text) };
}

export function codeContent(source: string, language = 'typescript'): BlockContent {
  return { kind: 'code', language, source, lineNumbers: false, filename: null };
}

export function makeBlock(content: BlockContent, at = 1_700_000_000_000): Block {
  return {
    id: newBlockId(),
    content,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    locked: false,
    color: null,
  };
}

export function makePlacement(block: Block, x: number, y: number, w = 320, h = 80): Placement {
  return {
    id: block.id,
    view: CANVAS_VIEW,
    x,
    y,
    w,
    h,
    z: 1,
    group: null,
    autoHeight: true,
    minH: null,
    collapsed: false,
  };
}

export const SAMPLE_PT = [
  'Reunião sobre orçamento do próximo trimestre com a equipe de produto',
  'Ideias para a viagem: Lisboa, Porto e Coimbra em outubro',
  'A configuração do servidor usa variáveis de ambiente para credenciais',
];
