// @ts-nocheck - plain JS module, not yet typed with JSDoc (see PROGRESS.md)
// Lớp truy cập RAG duy nhất. Mọi tra cứu/ghi đều đi qua đây và kiểm tra quyền trước.
// Principal: { role: 0 | 1 | 3, userId?: string }.
// Khách (0) không có tài khoản. Danh tính phải lấy từ phiên đăng nhập, KHÔNG lấy từ lời AI khai.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROLE = { GUEST: 0, STUDENT: 1, ADMIN: 3 };
export const GUEST = Object.freeze({ role: 0 });

export class AccessError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AccessError';
  }
}

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB = process.env.OPENSTAR_RAG_DB ?? join(here, '..', '..', 'data', 'rag.db');

export function openDb(path = DEFAULT_DB) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'));
  return db;
}

const nowIso = () => new Date().toISOString();

export function createRag(db) {
  const audit = (p, action, detail, allowed) =>
    db
      .prepare(
        'INSERT INTO audit_log (at, user_id, role, action, detail, allowed) VALUES (?,?,?,?,?,?)',
      )
      .run(nowIso(), p.userId ?? null, p.role, action, detail ?? null, allowed ? 1 : 0);

  // Xác minh principal với DB: role và userId phải khớp tài khoản thật.
  function resolve(p) {
    if (!p || p.role === ROLE.GUEST) return GUEST;
    const u = db.prepare('SELECT id, role FROM users WHERE id = ?').get(p.userId ?? '');
    if (!u || u.role !== p.role) throw new AccessError('Tài khoản không hợp lệ');
    return { role: u.role, userId: u.id };
  }
  const need = (p, minRole, action) => {
    if (p.role < minRole) {
      audit(p, action, 'denied', false);
      throw new AccessError('Không đủ quyền: ' + action);
    }
  };
  const groupsOf = (p) =>
    p.role === ROLE.STUDENT
      ? db
          .prepare('SELECT group_id FROM user_groups WHERE user_id = ?')
          .all(p.userId)
          .map((r) => r.group_id)
      : [];

  // Mệnh đề WHERE quyền xem tài liệu; áp dụng trong SQL trước khi chunk nào được trả về.
  function docFilter(p) {
    if (p.role === ROLE.ADMIN) return { sql: '1 = 1', params: [] };
    if (p.role === ROLE.GUEST) return { sql: "d.visibility = 'public'", params: [] };
    const gs = groupsOf(p);
    const marks = gs.map(() => '?').join(',');
    return {
      sql:
        "(d.visibility = 'public' OR (d.visibility = 'internal' AND (d.group_id IS NULL" +
        (gs.length ? ' OR d.group_id IN (' + marks + ')' : '') +
        ')))',
      params: gs,
    };
  }

  const ftsQuery = (q) => {
    const terms = String(q).match(/[\p{L}\p{N}]+/gu) ?? [];
    // Speech-to-text often splits one name in two ("Soil Net" for SoilNet): also try adjacent words joined.
    const joined = terms.slice(1).map((t, i) => terms[i] + t);
    return [...new Set([...terms, ...joined])].map((t) => '"' + t + '"').join(' OR ');
  };

  return {
    resolve,

    // Tra cứu tài liệu (RAG). Chỉ trả chunk người hỏi được phép xem.
    search(principal, query, limit = 5) {
      const p = resolve(principal);
      const match = ftsQuery(query);
      audit(p, 'search', query, true);
      if (!match) return [];
      const f = docFilter(p);
      return db
        .prepare(
          `SELECT d.id AS documentId, d.title, d.visibility, d.group_id AS groupId, d.is_dummy AS isDummy,
                  c.content, bm25(chunks_fts) AS score
           FROM chunks_fts
           JOIN chunks c ON c.id = chunks_fts.rowid
           JOIN documents d ON d.id = c.document_id
           WHERE chunks_fts MATCH ? AND ${f.sql}
           ORDER BY score LIMIT ?`,
        )
        .all(match, ...f.params, Math.min(Math.max(limit | 0, 1), 20));
    },

    // Dữ liệu vận hành: chỉ sinh viên trở lên.
    soil(principal, { plot, days = 1 } = {}) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'soil');
      const since = new Date(Date.now() - days * 864e5).toISOString();
      return db
        .prepare(
          `SELECT plot, taken_at AS takenAt, moisture_pct AS moisture, nitrogen_mgkg AS nitrogen,
                  phosphorus_mgkg AS phosphorus, potassium_mgkg AS potassium, ph, temp_c AS tempC
           FROM soil_readings WHERE taken_at >= ? AND (? IS NULL OR plot = ?)
           ORDER BY taken_at DESC LIMIT 200`,
        )
        .all(since, plot ?? null, plot ?? null);
    },
    robots(principal) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'robots');
      return db
        .prepare('SELECT id, name, status, battery_pct AS battery, location, note FROM robots')
        .all();
    },
    schedule(principal, { from = nowIso().slice(0, 10), days = 7 } = {}) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'schedule');
      const to = new Date(Date.parse(from) + days * 864e5).toISOString().slice(0, 10);
      const gs = groupsOf(p);
      const rows = db
        .prepare(
          'SELECT day, start_time AS start, end_time AS end, title, group_id AS groupId FROM work_schedule WHERE day >= ? AND day < ? ORDER BY day, start_time',
        )
        .all(from, to);
      // Lịch của nhóm khác (nếu có group) chỉ admin hoặc thành viên mới thấy.
      return rows.filter((r) => !r.groupId || p.role === ROLE.ADMIN || gs.includes(r.groupId));
    },
    devices(principal) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'devices');
      return db.prepare('SELECT id, name, kind, location, specs FROM devices').all();
    },
    bookings(principal, { deviceId, days = 7 } = {}) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'bookings');
      const from = nowIso();
      const to = new Date(Date.now() + days * 864e5).toISOString();
      return db
        .prepare(
          `SELECT b.id, b.device_id AS deviceId, u.name AS userName, b.user_id AS userId, b.start_at AS startAt,
                  b.end_at AS endAt, b.purpose
           FROM bookings b JOIN users u ON u.id = b.user_id
           WHERE b.status = 'confirmed' AND b.end_at > ? AND b.start_at < ? AND (? IS NULL OR b.device_id = ?)
           ORDER BY b.start_at`,
        )
        .all(from, to, deviceId ?? null, deviceId ?? null);
    },

    // Đặt lịch: sinh viên chỉ đặt cho chính mình; admin đặt hộ được.
    book(principal, { deviceId, startAt, endAt, purpose, forUserId }) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'book');
      const owner = forUserId && forUserId !== p.userId ? forUserId : p.userId;
      if (owner !== p.userId && p.role !== ROLE.ADMIN) {
        audit(p, 'book', 'forUserId denied', false);
        throw new AccessError('Chỉ admin được đặt hộ người khác');
      }
      const s = Date.parse(startAt);
      const e = Date.parse(endAt);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s)
        throw new Error('Thời gian không hợp lệ');
      if (e - s > 72 * 36e5) throw new Error('Tối đa 72 giờ mỗi lần đặt');
      if (!db.prepare('SELECT 1 FROM devices WHERE id = ?').get(deviceId))
        throw new Error('Không có thiết bị ' + deviceId);
      const S = new Date(s).toISOString();
      const E = new Date(e).toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        const clash = db
          .prepare(
            "SELECT id FROM bookings WHERE device_id = ? AND status = 'confirmed' AND start_at < ? AND end_at > ?",
          )
          .get(deviceId, E, S);
        if (clash) throw new Error('Thiết bị đã có người đặt trong khung giờ này');
        const r = db
          .prepare(
            'INSERT INTO bookings (device_id, user_id, start_at, end_at, purpose) VALUES (?,?,?,?,?)',
          )
          .run(deviceId, owner, S, E, purpose ?? null);
        db.exec('COMMIT');
        audit(p, 'book', `${deviceId} ${S}..${E}`, true);
        return { id: Number(r.lastInsertRowid), deviceId, startAt: S, endAt: E };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    cancelBooking(principal, bookingId) {
      const p = resolve(principal);
      need(p, ROLE.STUDENT, 'cancelBooking');
      const b = db.prepare('SELECT user_id FROM bookings WHERE id = ?').get(bookingId);
      if (!b) throw new Error('Không có lịch đặt này');
      if (b.user_id !== p.userId && p.role !== ROLE.ADMIN) {
        audit(p, 'cancelBooking', String(bookingId), false);
        throw new AccessError('Chỉ huỷ được lịch của chính mình');
      }
      db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(bookingId);
      audit(p, 'cancelBooking', String(bookingId), true);
    },

    // --- Chỉ admin ---
    upsertDocument(principal, doc) {
      const p = resolve(principal);
      need(p, ROLE.ADMIN, 'upsertDocument');
      if (!['public', 'internal'].includes(doc.visibility))
        throw new Error('visibility không hợp lệ');
      const groupId = doc.visibility === 'internal' ? (doc.groupId ?? null) : null;
      if (groupId && !db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId))
        throw new Error('Nhóm không tồn tại');
      db.exec('BEGIN IMMEDIATE');
      try {
        let id = doc.id;
        const vals = [
          doc.title,
          doc.category ?? 'khac',
          doc.visibility,
          groupId,
          doc.body,
          doc.isDummy ? 1 : 0,
          p.userId,
          nowIso(),
        ];
        if (id) {
          db.prepare(
            'UPDATE documents SET title=?, category=?, visibility=?, group_id=?, body=?, is_dummy=?, updated_by=?, updated_at=? WHERE id=?',
          ).run(...vals, id);
          for (const c of db.prepare('SELECT id FROM chunks WHERE document_id = ?').all(id)) {
            db.prepare('DELETE FROM chunks_fts WHERE rowid = ?').run(c.id);
          }
          db.prepare('DELETE FROM chunks WHERE document_id = ?').run(id);
        } else {
          id = Number(
            db
              .prepare(
                'INSERT INTO documents (title, category, visibility, group_id, body, is_dummy, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?)',
              )
              .run(...vals).lastInsertRowid,
          );
        }
        chunkText(doc.body).forEach((text, i) => {
          const cid = Number(
            db
              .prepare('INSERT INTO chunks (document_id, ord, content) VALUES (?,?,?)')
              .run(id, i, text).lastInsertRowid,
          );
          db.prepare('INSERT INTO chunks_fts (rowid, content, title) VALUES (?,?,?)').run(
            cid,
            text,
            doc.title,
          );
        });
        db.exec('COMMIT');
        audit(p, 'upsertDocument', `${id} ${doc.title}`, true);
        return id;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    deleteDocument(principal, id) {
      const p = resolve(principal);
      need(p, ROLE.ADMIN, 'deleteDocument');
      for (const c of db.prepare('SELECT id FROM chunks WHERE document_id = ?').all(id)) {
        db.prepare('DELETE FROM chunks_fts WHERE rowid = ?').run(c.id);
      }
      db.prepare('DELETE FROM documents WHERE id = ?').run(id);
      audit(p, 'deleteDocument', String(id), true);
    },
    setRole(principal, userId, role) {
      const p = resolve(principal);
      need(p, ROLE.ADMIN, 'setRole');
      if (![1, 3].includes(role)) throw new Error('role phải là 1 hoặc 3');
      if (userId === p.userId && role !== ROLE.ADMIN)
        throw new Error('Admin không tự hạ quyền của mình');
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
      audit(p, 'setRole', `${userId} -> ${role}`, true);
    },
    addUser(principal, { id, name, role = 1 }) {
      const p = resolve(principal);
      need(p, ROLE.ADMIN, 'addUser');
      db.prepare('INSERT INTO users (id, name, role) VALUES (?,?,?)').run(id, name, role);
      audit(p, 'addUser', id, true);
    },
    setGroupMember(principal, userId, groupId, member) {
      const p = resolve(principal);
      need(p, ROLE.ADMIN, 'setGroupMember');
      if (member)
        db.prepare('INSERT OR IGNORE INTO user_groups (user_id, group_id) VALUES (?,?)').run(
          userId,
          groupId,
        );
      else
        db.prepare('DELETE FROM user_groups WHERE user_id = ? AND group_id = ?').run(
          userId,
          groupId,
        );
      audit(p, 'setGroupMember', `${userId} ${groupId} ${member}`, true);
    },
    auditLog(principal, limit = 50) {
      const p = resolve(principal);
      need(p, ROLE.ADMIN, 'auditLog');
      return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
    },
  };
}

// Cắt theo đoạn (dòng trống), gộp đoạn ngắn, giới hạn ~600 ký tự mỗi chunk.
export function chunkText(body, max = 600) {
  const out = [];
  let cur = '';
  for (const para of String(body)
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (cur && cur.length + para.length + 2 > max) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? cur + '\n\n' + para : para;
    while (cur.length > max * 1.5) {
      out.push(cur.slice(0, max));
      cur = cur.slice(max);
    }
  }
  if (cur) out.push(cur);
  return out;
}
