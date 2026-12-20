import { parser, type QualifiedAttribute } from 'sax';
import type { StructureNode } from './structure';
interface ElementRecord {
  node: StructureNode;
  start: number;
  end: number;
  openingEnd: number;
  closingStart: number;
  elements: ElementRecord[];
  mixed: boolean;
  preserve: boolean;
}
export function inspectXml(
  source: string,
  budget: (depth: number) => void,
  entitiesDisabled: () => never,
): { root: StructureNode; formatted: string } {
  const options = { xmlns: true, strictEntities: true, position: true } as const;
  const xml = parser(true, options);
  const stack: ElementRecord[] = [];
  let attributeNames = new Set<string>();
  xml.onopentagstart = () => {
    attributeNames = new Set();
  };
  xml.onattribute = (attribute) => {
    const qualified = attribute as QualifiedAttribute;
    const key = `${qualified.uri}|${qualified.local}`;
    if (attributeNames.has(key)) throw new Error('duplicate XML attribute');
    attributeNames.add(key);
  };
  let root: ElementRecord | null = null;
  xml.onerror = (error) => {
    throw error;
  };
  xml.ondoctype = entitiesDisabled;
  xml.onsgmldeclaration = entitiesDisabled;
  xml.onopentag = (tag) => {
    budget(stack.length);
    const parent = stack.at(-1);
    const attributes = Object.values(tag.attributes).map((attr) => {
      budget(stack.length + 1);
      return { label: `@${attr.name}`, value: attr.value, kind: 'attribute' as const };
    });
    const space = Object.values(tag.attributes).find((attr) => attr.name === 'xml:space')?.value;
    const element: ElementRecord = {
      node: { label: tag.name, kind: 'element', value: '0', children: attributes },
      start: xml.startTagPosition - 1,
      end: 0,
      openingEnd: xml.position,
      closingStart: xml.position,
      elements: [],
      mixed: false,
      preserve: space === 'preserve' || (space !== 'default' && (parent?.preserve ?? false)),
    };
    if (parent) {
      parent.node.children!.push(element.node);
      parent.elements.push(element);
    } else {
      if (root) throw new Error('multiple XML roots');
      root = element;
    }
    stack.push(element);
  };
  const leaf = (label: string, value: string, mixed: boolean) => {
    const parent = stack.at(-1);
    if (!parent) return;
    budget(stack.length);
    parent.node.children!.push({ label, value, kind: 'text' });
    parent.mixed ||= mixed;
  };
  xml.ontext = (text) => {
    if (text.trim()) leaf('#text', text, true);
  };
  xml.oncdata = (text) => leaf('#cdata', text, true);
  xml.oncomment = (text) => leaf('#comment', text, true);
  xml.onprocessinginstruction = (pi) => leaf(`?${pi.name}`, pi.body, true);
  xml.onclosetag = () => {
    const element = stack.pop()!;
    element.end = xml.position;
    element.closingStart =
      element.openingEnd === element.end ? element.end : source.lastIndexOf('</', element.end);
    element.node.value = String(element.node.children!.length);
  };
  xml.write(source).close();
  if (!root) throw new Error('missing XML root');
  const element = root as ElementRecord;
  const pretty = (record: ElementRecord, depth: number): string => {
    const pad = '  '.repeat(depth);
    if (record.preserve || record.mixed || !record.elements.length)
      return pad + source.slice(record.start, record.end);
    return `${pad}${source.slice(record.start, record.openingEnd)}\n${record.elements.map((child) => pretty(child, depth + 1)).join('\n')}\n${pad}${source.slice(record.closingStart, record.end)}`;
  };
  return {
    root: element.node,
    formatted: source.slice(0, element.start) + pretty(element, 0) + source.slice(element.end),
  };
}
