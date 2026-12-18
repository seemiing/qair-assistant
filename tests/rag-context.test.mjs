// @ts-nocheck - plain JS module, not yet typed with JSDoc (see PROGRESS.md)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, createRag, GUEST } from '../server/rag/access.mjs';
import { buildContext } from '../brain/rag-context.mjs';

let dir;
let db;
let rag;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ragctx-'));
  const p = join(dir, 'rag.db');
  execFileSync(process.execPath, ['server/rag/seed.mjs'], {
    env: { ...process.env, OPENSTAR_RAG_DB: p },
    stdio: 'pipe',
  });
  db = openDb(p);
  rag = createRag(db);
});
afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('buildContext', () => {
  it('gives a visitor public excerpts', () => {
    expect(buildContext(rag, GUEST, 'liên hệ tham quan lab')).toContain('Tham quan');
  });
  it('never leaks internal text to a visitor', () => {
    const ctx = buildContext(
      rag,
      GUEST,
      'hiệu chuẩn cảm biến NPK dung dịch chuẩn an toàn pin lithium',
    );
    expect(ctx).not.toContain('LiPo');
    expect(ctx).not.toContain('dung dịch chuẩn đạm');
  });
  it('tells the agent not to guess when nothing matches', () => {
    expect(buildContext(rag, GUEST, 'zzzqqq')).toContain('Do not guess');
  });
  it('is bounded in size', () => {
    expect(buildContext(rag, { role: 3, userId: 'u-admin' }, 'robot cảm biến').length).toBeLessThan(
      3200,
    );
  });
});
