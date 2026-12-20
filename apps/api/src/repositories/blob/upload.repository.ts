import type { Queryable } from '../../infra/database/database.ts';

export interface UploadRow {
  id: string;
  vault_id: string;
  key: string;
  device_id: string;
  store_id: string;
  size: number;
  part_size: number;
  updated_at: number;
}

export interface PartRow {
  part: number;
  sha256: string;
  etag: string | null;
}

export class UploadRepository {
  constructor(private readonly q: Queryable) {}

  find(vaultId: string, key: string): Promise<UploadRow | null> {
    return this.q.one('SELECT * FROM blob_uploads WHERE vault_id = $1 AND key = $2', [
      vaultId,
      key,
    ]);
  }

  async create(upload: UploadRow): Promise<void> {
    await this.q.query(
      `INSERT INTO blob_uploads (id, vault_id, key, device_id, store_id, size, part_size, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        upload.id,
        upload.vault_id,
        upload.key,
        upload.device_id,
        upload.store_id,
        upload.size,
        upload.part_size,
        upload.updated_at,
      ],
    );
  }

  async touch(id: string, now: number): Promise<void> {
    await this.q.query('UPDATE blob_uploads SET updated_at = $2 WHERE id = $1', [id, now]);
  }

  async remove(id: string): Promise<void> {
    await this.q.query('DELETE FROM blob_uploads WHERE id = $1', [id]);
  }

  parts(uploadId: string): Promise<PartRow[]> {
    return this.q.query(
      'SELECT part, sha256, etag FROM blob_upload_parts WHERE upload_id = $1 ORDER BY part',
      [uploadId],
    );
  }

  /** Binds the part number to this hash, or returns the hash it is already bound to. */
  async claimPart(uploadId: string, part: number, sha256: string): Promise<string> {
    const row = await this.q.one<{ sha256: string }>(
      `INSERT INTO blob_upload_parts (upload_id, part, sha256) VALUES ($1, $2, $3)
       ON CONFLICT (upload_id, part) DO UPDATE SET sha256 = blob_upload_parts.sha256
       RETURNING sha256`,
      [uploadId, part, sha256],
    );
    return row!.sha256;
  }

  async storedPart(uploadId: string, part: number, etag: string): Promise<void> {
    await this.q.query(
      'UPDATE blob_upload_parts SET etag = $3 WHERE upload_id = $1 AND part = $2',
      [uploadId, part, etag],
    );
  }
}
