// @ts-nocheck - plain JS module, not yet typed with JSDoc (see PROGRESS.md)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, createRag, AccessError, GUEST } from '../server/rag/access.mjs';

let dir;
let dbPath;
let db;
let rag;
const admin = { role: 3, userId: 'u-admin' };
const an = { role: 1, userId: 'u-an' }; // nhóm Robot
const binh = { role: 1, userId: 'u-binh' }; // nhóm Cảm biến đất
const dung = { role: 1, userId: 'u-dung' }; // không nhóm

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rag-'));
  dbPath = join(dir, 'rag.db');
  execFileSync(process.execPath, ['server/rag/seed.mjs'], {
    env: { ...process.env, OPENSTAR_RAG_DB: dbPath },
    stdio: 'pipe',
  });
  db = openDb(dbPath);
  rag = createRag(db);
});
afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const titles = (rows) => rows.map((r) => r.title);
const internal = (rows) => rows.filter((r) => r.visibility === 'internal');

describe('tra cứu tài liệu theo quyền', () => {
  it('khách chỉ thấy tài liệu công khai', () => {
    const rows = rag.search(GUEST, 'hiệu chuẩn cảm biến', 20);
    expect(rows.every((r) => r.visibility === 'public')).toBe(true);
    expect(rag.search(GUEST, 'giới thiệu lab').length).toBeGreaterThan(0);
    expect(internal(rag.search(GUEST, 'an toàn pin lithium', 20))).toEqual([]);
  });
  it('sinh viên thấy nội bộ chung và của nhóm mình, không thấy nhóm khác', () => {
    expect(
      titles(rag.search(an, 'hiệu chuẩn bánh xe IMU')).some((t) => t.includes('bánh xe')),
    ).toBe(true);
    expect(
      internal(rag.search(an, 'hiệu chuẩn cảm biến NPK dung dịch chuẩn', 20)).filter(
        (r) => r.groupId === 'g-soil',
      ),
    ).toEqual([]);
    expect(
      rag
        .search(binh, 'hiệu chuẩn cảm biến NPK dung dịch chuẩn')
        .some((r) => r.groupId === 'g-soil'),
    ).toBe(true);
    expect(rag.search(an, 'an toàn pin lithium').length).toBeGreaterThan(0);
  });
  it('sinh viên chưa vào nhóm chỉ thấy công khai và nội bộ chung', () => {
    const rows = rag.search(dung, 'quy trình', 20);
    expect(rows.every((r) => r.groupId === null)).toBe(true);
  });
  it('admin thấy tất cả', () => {
    expect(
      rag
        .search(admin, 'hiệu chuẩn cảm biến NPK dung dịch chuẩn')
        .some((r) => r.groupId === 'g-soil'),
    ).toBe(true);
  });
  it('tìm không phân biệt dấu', () => {
    expect(rag.search(GUEST, 'huong nghien cuu').length).toBeGreaterThan(0);
  });
  it('tìm được tên bị tách đôi do nhận giọng nói (Soil Net -> SoilNet)', () => {
    expect(
      rag.search(GUEST, 'tell me about Soil Net').some((r) => r.title.includes('SoilNet')),
    ).toBe(true);
    expect(rag.search(GUEST, 'what about soilnet').some((r) => r.title.includes('SoilNet'))).toBe(
      true,
    );
  });
  it('khách hỏi được cả 5 dự án', () => {
    for (const n of ['AgriBot', 'StrawPick', 'SoilNet', 'LeafGuard', 'AquaSmart']) {
      expect(
        rag
          .search(GUEST, `tell me about the ${n} project`)
          .some((r) => r.title.includes(n) && r.visibility === 'public'),
      ).toBe(true);
    }
  });
  it('không bị chèn cú pháp FTS', () => {
    expect(() => rag.search(GUEST, '"" OR * NEAR( x')).not.toThrow();
  });
  it('principal giả mạo bị từ chối', () => {
    expect(() => rag.search({ role: 3, userId: 'u-an' }, 'x')).toThrow(AccessError);
    expect(() => rag.search({ role: 1, userId: 'khong-ton-tai' }, 'x')).toThrow(AccessError);
    expect(() => rag.search({ role: 3 }, 'x')).toThrow(AccessError);
  });
});

describe('dữ liệu vận hành', () => {
  it('khách bị chặn', () => {
    for (const f of ['soil', 'robots', 'schedule', 'devices', 'bookings']) {
      expect(() => rag[f](GUEST)).toThrow(AccessError);
    }
  });
  it('sinh viên đọc được', () => {
    expect(rag.soil(an, { days: 2 }).length).toBeGreaterThan(0);
    expect(rag.robots(an).length).toBe(3);
    expect(rag.devices(an).length).toBe(8);
  });
});

describe('đặt lịch thiết bị', () => {
  const far = (h) => new Date(Date.now() + 30 * 864e5 + h * 36e5).toISOString();
  it('khách không đặt được', () => {
    expect(() => rag.book(GUEST, { deviceId: 'dev-rpi2', startAt: far(0), endAt: far(1) })).toThrow(
      AccessError,
    );
  });
  it('đặt, chống trùng, huỷ', () => {
    const b = rag.book(an, { deviceId: 'dev-rpi2', startAt: far(0), endAt: far(4) });
    expect(() => rag.book(binh, { deviceId: 'dev-rpi2', startAt: far(2), endAt: far(6) })).toThrow(
      /đã có người đặt/,
    );
    expect(() =>
      rag.book(binh, { deviceId: 'dev-rpi2', startAt: far(4), endAt: far(6) }),
    ).not.toThrow();
    expect(() => rag.cancelBooking(binh, b.id)).toThrow(AccessError);
    rag.cancelBooking(an, b.id);
    expect(() =>
      rag.book(dung, { deviceId: 'dev-rpi2', startAt: far(0), endAt: far(3) }),
    ).not.toThrow();
  });
  it('sinh viên không đặt hộ người khác, admin được', () => {
    expect(() =>
      rag.book(an, { deviceId: 'dev-rpi3', startAt: far(0), endAt: far(1), forUserId: 'u-binh' }),
    ).toThrow(AccessError);
    expect(() =>
      rag.book(admin, {
        deviceId: 'dev-rpi3',
        startAt: far(0),
        endAt: far(1),
        forUserId: 'u-binh',
      }),
    ).not.toThrow();
  });
  it('từ chối thời gian sai hoặc quá 72 giờ', () => {
    expect(() => rag.book(an, { deviceId: 'dev-rpi3', startAt: far(5), endAt: far(4) })).toThrow();
    expect(() => rag.book(an, { deviceId: 'dev-rpi3', startAt: far(10), endAt: far(100) })).toThrow(
      /72/,
    );
  });
});

describe('chỉ admin quản trị', () => {
  it('sinh viên và khách không sửa tài liệu, không cấp quyền', () => {
    const doc = { title: 'x', visibility: 'public', body: 'y' };
    expect(() => rag.upsertDocument(an, doc)).toThrow(AccessError);
    expect(() => rag.upsertDocument(GUEST, doc)).toThrow(AccessError);
    expect(() => rag.setRole(an, 'u-binh', 3)).toThrow(AccessError);
    expect(() => rag.setGroupMember(an, 'u-an', 'g-soil', true)).toThrow(AccessError);
    expect(() => rag.auditLog(an)).toThrow(AccessError);
  });
  it('admin thêm tài liệu nội bộ nhóm và cấp quyền nhóm cho sinh viên', () => {
    const id = rag.upsertDocument(admin, {
      title: 'Tài liệu thử',
      visibility: 'internal',
      groupId: 'g-soil',
      body: 'Nội dung kiểm thử duy nhất zebraquartz',
      isDummy: true,
    });
    expect(rag.search(an, 'zebraquartz')).toEqual([]);
    rag.setGroupMember(admin, 'u-an', 'g-soil', true);
    expect(rag.search(an, 'zebraquartz').length).toBe(1);
    rag.setGroupMember(admin, 'u-an', 'g-soil', false);
    expect(rag.search(an, 'zebraquartz')).toEqual([]);
    rag.upsertDocument(admin, {
      id,
      title: 'Tài liệu thử',
      visibility: 'public',
      body: 'Đã công khai zebraquartz',
    });
    expect(rag.search(GUEST, 'zebraquartz').length).toBe(1);
    rag.deleteDocument(admin, id);
    expect(rag.search(admin, 'zebraquartz')).toEqual([]);
  });
  it('ghi audit log, kể cả lần bị từ chối', () => {
    const log = rag.auditLog(admin, 200);
    expect(log.some((r) => r.allowed === 0 && r.action === 'upsertDocument')).toBe(true);
    expect(log.some((r) => r.action === 'search')).toBe(true);
  });
});
