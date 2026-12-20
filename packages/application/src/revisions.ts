import { type Block, type BlockContent, type BlockId, newRevisionId } from '@omnory/domain';
import type { VaultRepository } from './ports';

const VERSIONED_KINDS = new Set<BlockContent['kind']>([
  'text',
  'code',
  'checklist',
  'table',
  'link',
]);

export class RevisionRecorder {
  private readonly baselines = new Map<BlockId, BlockContent>();

  constructor(
    private readonly repository: VaultRepository,
    private readonly now: () => number = Date.now,
    private readonly keep: () => number = () => 50,
  ) {}

  reset(): void {
    this.baselines.clear();
  }

  begin(block: Block): void {
    if (VERSIONED_KINDS.has(block.content.kind) && !this.baselines.has(block.id)) {
      this.baselines.set(block.id, block.content);
    }
  }

  async end(block: Block | undefined): Promise<boolean> {
    if (!block) return false;
    const baseline = this.baselines.get(block.id);
    this.baselines.delete(block.id);
    if (!baseline || JSON.stringify(baseline) === JSON.stringify(block.content)) return false;
    await this.repository.putRevision(
      { id: newRevisionId(), blockId: block.id, content: baseline, createdAt: this.now() },
      Math.max(1, Math.floor(this.keep())),
    );
    return true;
  }
}
