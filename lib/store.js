// Kho dữ liệu: Postgres (Neon) khi chạy thật; file JSON khi chạy thử trên máy (không dùng trên Vercel).
import fs from 'node:fs';
import path from 'node:path';

// Vercel/Neon có thể đặt tên biến kèm tiền tố (vd STORAGE_DATABASE_URL), nên quét các tên thường gặp.
function findDbUrl() {
  const env = process.env;
  const exact = ['DATABASE_URL', 'POSTGRES_URL', 'POSTGRES_URL_NON_POOLING'];
  for (const k of exact) if (env[k]) return env[k];
  const keys = Object.keys(env).filter((k) => /(DATABASE_URL|POSTGRES_URL)$/.test(k) && /^postgres(ql)?:\/\//.test(env[k] || ''));
  keys.sort((a, b) => (/UNPOOLED|NON_POOLING/.test(a) ? 1 : 0) - (/UNPOOLED|NON_POOLING/.test(b) ? 1 : 0));
  return keys.length ? env[keys[0]] : undefined;
}
const DB_URL = findDbUrl();
const ON_VERCEL = !!process.env.VERCEL;

function noDb() { const e = new Error('no db'); e.code = 'NO_DB'; return e; }

/* ---------------- Postgres (Neon) ---------------- */
async function pgStore() {
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(DB_URL);
  let ready;
  const init = () => (ready ||= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS exams (
      id text PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'locked', pinned_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
      q_count int NOT NULL, max_score double precision NOT NULL, data jsonb NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS submissions (
      id bigserial PRIMARY KEY, exam_id text NOT NULL, student_key text NOT NULL,
      name text NOT NULL, class_name text NOT NULL, school text NOT NULL, province text NOT NULL,
      attempt int NOT NULL, score double precision NOT NULL, max_score double precision NOT NULL,
      answers jsonb NOT NULL, detail jsonb NOT NULL, ip_hash text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS users (
      username text PRIMARY KEY, display_name text NOT NULL, name text NOT NULL, grade int NOT NULL,
      school text NOT NULL, province text NOT NULL, pw_enc text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS class_code text NOT NULL DEFAULT ''`;
    await sql`CREATE TABLE IF NOT EXISTS admins (username text PRIMARY KEY, display_name text NOT NULL, pw_hash text NOT NULL, disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())`;
    await sql`ALTER TABLE admins ADD COLUMN IF NOT EXISTS classes text NOT NULL DEFAULT ''`;
    await sql`ALTER TABLE admins ADD COLUMN IF NOT EXISTS pw_enc text NOT NULL DEFAULT ''`;
    await sql`CREATE TABLE IF NOT EXISTS admin_log (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), admin text NOT NULL, action text NOT NULL, detail text NOT NULL DEFAULT '', ok boolean NOT NULL DEFAULT true, err text NOT NULL DEFAULT '')`;
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'approved'`;
    await sql`CREATE TABLE IF NOT EXISTS classes (code text PRIMARY KEY, grade int NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS starts (
      exam_id text NOT NULL, student_key text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (exam_id, student_key))`;
    await sql`CREATE INDEX IF NOT EXISTS sub_exam_idx ON submissions (exam_id, submitted_at)`;
    await sql`CREATE INDEX IF NOT EXISTS sub_ip_idx ON submissions (ip_hash, submitted_at)`;
  })());
  const meta = (r) => ({ id: r.id, title: r.title, description: r.description, status: r.status,
    pinnedAt: r.pinned_at ? new Date(r.pinned_at).toISOString() : null, createdAt: new Date(r.created_at).toISOString(),
    questionCount: r.q_count, maxScore: r.max_score, submissions: r.subs != null ? Number(r.subs) : undefined,
    openAt: r.open_at ?? r.data?.openAt ?? null, closeAt: r.close_at ?? r.data?.closeAt ?? null,
    grade: r.grade_ != null ? Number(r.grade_) : (r.data?.grade ?? null),
    classCode: r.class_ ?? r.data?.classCode ?? null,
    durationMin: r.dur_ != null ? Number(r.dur_) : (r.data?.durationMin ?? 0) });
  const usr = (r) => r && ({ username: r.username, displayName: r.display_name, name: r.name, grade: Number(r.grade), classCode: r.class_code || '', status: r.status || 'approved', school: r.school, province: r.province, pwEnc: r.pw_enc, createdAt: new Date(r.created_at).toISOString() });
  const sub = (r) => ({ id: Number(r.id), name: r.name, className: r.class_name, school: r.school, province: r.province,
    key: r.student_key, attempt: r.attempt, score: r.score, maxScore: r.max_score, answers: r.answers, detail: r.detail, submittedAt: new Date(r.submitted_at).toISOString() });
  return {
    async listExams() {
      await init();
      const rows = await sql`SELECT e.id,e.title,e.description,e.status,e.pinned_at,e.created_at,e.q_count,e.max_score,
        e.data->>'openAt' AS open_at, e.data->>'closeAt' AS close_at, e.data->>'grade' AS grade_, e.data->>'classCode' AS class_, e.data->>'durationMin' AS dur_,
        (SELECT count(*) FROM submissions s WHERE s.exam_id=e.id) AS subs FROM exams e`;
      return rows.map(meta);
    },
    async getExam(id) {
      await init();
      const r = (await sql`SELECT * FROM exams WHERE id=${id}`)[0];
      return r ? { ...meta(r), exam: r.data } : null;
    },
    async createExam(exam, replace) {
      await init();
      const ex = (await sql`SELECT 1 FROM exams WHERE id=${exam.id}`)[0];
      if (ex && !replace) return false;
      const data = JSON.stringify(exam);
      if (ex) await sql`UPDATE exams SET title=${exam.title}, description=${exam.description}, q_count=${exam.questions.length}, max_score=${exam.maxScore}, data=${data}::jsonb WHERE id=${exam.id}`;
      else await sql`INSERT INTO exams (id,title,description,q_count,max_score,data) VALUES (${exam.id},${exam.title},${exam.description},${exam.questions.length},${exam.maxScore},${data}::jsonb)`;
      return true;
    },
    async setStatus(id, status) {
      await init();
      if (status === 'open') await sql`UPDATE exams SET status='open', pinned_at=now() WHERE id=${id}`;
      else await sql`UPDATE exams SET status='locked' WHERE id=${id}`;
    },
    async pin(id) { await init(); await sql`UPDATE exams SET pinned_at=now() WHERE id=${id}`; },
    async deleteExam(id) { await init(); await sql`DELETE FROM submissions WHERE exam_id=${id}`; await sql`DELETE FROM exams WHERE id=${id}`; },
    async clearSubmissions(id) { await init(); await sql`DELETE FROM submissions WHERE exam_id=${id}`; },
    async countAttempts(examId, key) { await init(); return Number((await sql`SELECT count(*) AS c FROM submissions WHERE exam_id=${examId} AND student_key=${key}`)[0].c); },
    async countRecentByIp(h, minutes) { await init(); return Number((await sql`SELECT count(*) AS c FROM submissions WHERE ip_hash=${h} AND submitted_at > now() - make_interval(mins => ${minutes})`)[0].c); },
    async addSubmission(s) {
      await init();
      await sql`INSERT INTO submissions (exam_id,student_key,name,class_name,school,province,attempt,score,max_score,answers,detail,ip_hash)
        VALUES (${s.examId},${s.key},${s.name},${s.className},${s.school},${s.province},${s.attempt},${s.score},${s.maxScore},${JSON.stringify(s.answers)}::jsonb,${JSON.stringify(s.detail)}::jsonb,${s.ipHash})`;
    },
    async setGrade(id, grade) {
      await init();
      const r = (await sql`SELECT data FROM exams WHERE id=${id}`)[0]; if (!r) return;
      const d = r.data; if (grade) d.grade = grade; else delete d.grade;
      await sql`UPDATE exams SET data=${JSON.stringify(d)}::jsonb WHERE id=${id}`;
    },
    async setClassCode(id, code) {
      await init();
      const r = (await sql`SELECT data FROM exams WHERE id=${id}`)[0]; if (!r) return;
      const d = r.data; if (code) d.classCode = code; else delete d.classCode;
      await sql`UPDATE exams SET data=${JSON.stringify(d)}::jsonb WHERE id=${id}`;
    },
    async listClasses() { await init(); return (await sql`SELECT code, grade FROM classes ORDER BY grade, code`).map((r) => ({ code: r.code, grade: Number(r.grade) })); },
    async addClass(code, grade) { await init(); return (await sql`INSERT INTO classes (code,grade) VALUES (${code},${grade}) ON CONFLICT (code) DO NOTHING RETURNING code`).length > 0; },
    async deleteClass(code) { await init(); await sql`DELETE FROM classes WHERE code=${code}`; },
    async listAdmins() { await init(); return (await sql`SELECT username, display_name, disabled, created_at, pw_enc, classes FROM admins ORDER BY created_at`).map((r) => ({ classes: (r.classes || '').split(',').filter(Boolean), username: r.username, displayName: r.display_name, pwEnc: r.pw_enc || '', disabled: r.disabled, createdAt: new Date(r.created_at).toISOString() })); },
    async getAdmin(username) { await init(); const r = (await sql`SELECT * FROM admins WHERE username=${username}`)[0]; return r ? { classes: (r.classes || '').split(',').filter(Boolean), username: r.username, displayName: r.display_name, pwHash: r.pw_hash, pwEnc: r.pw_enc || '', disabled: r.disabled } : null; },
    async createAdmin(username, displayName, pwHash, pwEnc = '') { await init(); return (await sql`INSERT INTO admins (username,display_name,pw_hash,pw_enc) VALUES (${username},${displayName},${pwHash},${pwEnc}) ON CONFLICT (username) DO NOTHING RETURNING username`).length > 0; },
    async setAdminPw(username, pwHash, pwEnc = '') { await init(); await sql`UPDATE admins SET pw_hash=${pwHash}, pw_enc=${pwEnc} WHERE username=${username}`; },
    async setAdminClasses(username, arr) { await init(); await sql`UPDATE admins SET classes=${arr.join(',')} WHERE username=${username}`; },
    async setAdminDisabled(username, d) { await init(); await sql`UPDATE admins SET disabled=${d} WHERE username=${username}`; },
    async deleteAdmin(username) { await init(); await sql`DELETE FROM admins WHERE username=${username}`; },
    async addLog(l) { await init(); await sql`INSERT INTO admin_log (admin,action,detail,ok,err) VALUES (${l.admin},${l.action},${l.detail || ''},${l.ok !== false},${l.err || ''})`; },
    async listLog(limit = 300) { await init(); return (await sql`SELECT * FROM admin_log ORDER BY id DESC LIMIT ${limit}`).map((r) => ({ id: Number(r.id), at: new Date(r.at).toISOString(), admin: r.admin, action: r.action, detail: r.detail, ok: r.ok, err: r.err })); },
    async setUserStatus(username, status) { await init(); await sql`UPDATE users SET status=${status} WHERE username=${username}`; },
    async setUserClass(username, code) { await init(); await sql`UPDATE users SET class_code=${code} WHERE username=${username}`; },
    async setDescription(id, text) {
      await init();
      const r = (await sql`SELECT data FROM exams WHERE id=${id}`)[0]; if (!r) return;
      const d = r.data; d.description = text;
      await sql`UPDATE exams SET description=${text}, data=${JSON.stringify(d)}::jsonb WHERE id=${id}`;
    },
    async setDuration(id, min) {
      await init();
      const r = (await sql`SELECT data FROM exams WHERE id=${id}`)[0]; if (!r) return;
      const d = r.data; if (min) d.durationMin = min; else delete d.durationMin;
      await sql`UPDATE exams SET data=${JSON.stringify(d)}::jsonb WHERE id=${id}`;
    },
    async startOnce(examId, key) {
      await init();
      await sql`INSERT INTO starts (exam_id, student_key) VALUES (${examId},${key}) ON CONFLICT DO NOTHING`;
      return new Date((await sql`SELECT started_at FROM starts WHERE exam_id=${examId} AND student_key=${key}`)[0].started_at).getTime();
    },
    async getStart(examId, key) {
      await init();
      const r = (await sql`SELECT started_at FROM starts WHERE exam_id=${examId} AND student_key=${key}`)[0];
      return r ? new Date(r.started_at).getTime() : null;
    },
    async clearStart(examId, key) { await init(); await sql`DELETE FROM starts WHERE exam_id=${examId} AND student_key=${key}`; },
    async createUser(u) {
      await init();
      const r = await sql`INSERT INTO users (username,display_name,name,grade,class_code,status,school,province,pw_enc) VALUES (${u.username},${u.displayName},${u.name},${u.grade},${u.classCode || ''},${u.status || 'approved'},${u.school},${u.province},${u.pwEnc}) ON CONFLICT (username) DO NOTHING RETURNING username`;
      return r.length > 0;
    },
    async getUser(username) { await init(); return usr((await sql`SELECT * FROM users WHERE username=${username}`)[0]) || null; },
    async listUsers() { await init(); return (await sql`SELECT * FROM users ORDER BY created_at ASC`).map(usr); },
    async renameUser(username, name) { await init(); await sql`UPDATE users SET name=${name} WHERE username=${username}`; },
    async deleteUser(username) { await init(); await sql`DELETE FROM users WHERE username=${username}`; },
    async listSubmissions(examId) { await init(); return (await sql`SELECT * FROM submissions WHERE exam_id=${examId} ORDER BY submitted_at ASC, id ASC`).map(sub); },
  };
}

/* ---------------- File JSON (chỉ để chạy thử) ---------------- */
function fileStore() {
  const dir = path.resolve(process.cwd(), '.data');
  const f = path.join(dir, 'db.json');
  const load = () => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return { exams: {}, subs: [], seq: 0, users: {} }; } };
  const save = (d) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(d)); };
  const meta = (e, subs) => ({ id: e.id, title: e.title, description: e.description, status: e.status, pinnedAt: e.pinnedAt, createdAt: e.createdAt,
    questionCount: e.data.questions.length, maxScore: e.data.maxScore, submissions: subs,
    openAt: e.data.openAt || null, closeAt: e.data.closeAt || null, grade: e.data.grade || null, classCode: e.data.classCode || null, durationMin: e.data.durationMin || 0 });
  return {
    async listExams() { const d = load(); return Object.values(d.exams).map((e) => meta(e, d.subs.filter((s) => s.examId === e.id).length)); },
    async getExam(id) { const e = load().exams[id]; return e ? { ...meta(e, 0), exam: e.data } : null; },
    async createExam(exam, replace) {
      const d = load(); const ex = d.exams[exam.id];
      if (ex && !replace) return false;
      d.exams[exam.id] = ex ? { ...ex, title: exam.title, description: exam.description, data: exam }
        : { id: exam.id, title: exam.title, description: exam.description, status: 'locked', pinnedAt: null, createdAt: new Date().toISOString(), data: exam };
      save(d); return true;
    },
    async setStatus(id, status) { const d = load(); const e = d.exams[id]; if (!e) return; e.status = status === 'open' ? 'open' : 'locked'; if (status === 'open') e.pinnedAt = new Date().toISOString(); save(d); },
    async pin(id) { const d = load(); if (d.exams[id]) { d.exams[id].pinnedAt = new Date().toISOString(); save(d); } },
    async deleteExam(id) { const d = load(); delete d.exams[id]; d.subs = d.subs.filter((s) => s.examId !== id); save(d); },
    async clearSubmissions(id) { const d = load(); d.subs = d.subs.filter((s) => s.examId !== id); save(d); },
    async countAttempts(examId, key) { return load().subs.filter((s) => s.examId === examId && s.key === key).length; },
    async countRecentByIp(h, minutes) { const t = Date.now() - minutes * 60000; return load().subs.filter((s) => s.ipHash === h && new Date(s.submittedAt).getTime() > t).length; },
    async addSubmission(s) { const d = load(); d.seq += 1; d.subs.push({ ...s, id: d.seq, submittedAt: new Date().toISOString() }); save(d); },
    async setGrade(id, grade) { const d = load(); const e = d.exams[id]; if (!e) return; if (grade) e.data.grade = grade; else delete e.data.grade; save(d); },
    async setClassCode(id, code) { const d = load(); const e = d.exams[id]; if (!e) return; if (code) e.data.classCode = code; else delete e.data.classCode; save(d); },
    async listClasses() { return [...(load().classes || [])].sort((a, b) => a.grade - b.grade || a.code.localeCompare(b.code)); },
    async addClass(code, grade) { const d = load(); d.classes ||= []; if (d.classes.some((c) => c.code === code)) return false; d.classes.push({ code, grade }); save(d); return true; },
    async deleteClass(code) { const d = load(); d.classes = (d.classes || []).filter((c) => c.code !== code); save(d); },
    async listAdmins() { return Object.values(load().admins || {}).map((a) => ({ classes: a.classes || [], username: a.username, displayName: a.displayName, pwEnc: a.pwEnc || '', disabled: !!a.disabled, createdAt: a.createdAt })); },
    async getAdmin(username) { return (load().admins || {})[username] || null; },
    async createAdmin(username, displayName, pwHash, pwEnc = '') { const d = load(); d.admins ||= {}; if (d.admins[username]) return false; d.admins[username] = { username, displayName, pwHash, pwEnc, disabled: false, createdAt: new Date().toISOString() }; save(d); return true; },
    async setAdminPw(username, pwHash, pwEnc = '') { const d = load(); const a = (d.admins || {})[username]; if (a) { a.pwHash = pwHash; a.pwEnc = pwEnc; save(d); } },
    async setAdminClasses(username, arr) { const d = load(); const a = (d.admins || {})[username]; if (a) { a.classes = arr; save(d); } },
    async setAdminDisabled(username, dis) { const d = load(); const a = (d.admins || {})[username]; if (a) { a.disabled = !!dis; save(d); } },
    async deleteAdmin(username) { const d = load(); delete (d.admins || {})[username]; save(d); },
    async addLog(l) { const d = load(); d.log ||= []; d.log.push({ id: d.log.length + 1, at: new Date().toISOString(), admin: l.admin, action: l.action, detail: l.detail || '', ok: l.ok !== false, err: l.err || '' }); save(d); },
    async listLog(limit = 300) { return [...(load().log || [])].reverse().slice(0, limit); },
    async setUserStatus(username, status) { const d = load(); const u = (d.users || {})[username]; if (u) { u.status = status; save(d); } },
    async setUserClass(username, code) { const d = load(); const u = (d.users || {})[username]; if (u) { u.classCode = code; save(d); } },
    async setDescription(id, text) { const d = load(); const e = d.exams[id]; if (!e) return; e.description = text; e.data.description = text; save(d); },
    async setDuration(id, min) { const d = load(); const e = d.exams[id]; if (!e) return; if (min) e.data.durationMin = min; else delete e.data.durationMin; save(d); },
    async startOnce(examId, key) { const d = load(); d.starts ||= {}; const k = examId + '|' + key; if (!d.starts[k]) { d.starts[k] = Date.now(); save(d); } return d.starts[k]; },
    async getStart(examId, key) { return (load().starts || {})[examId + '|' + key] || null; },
    async clearStart(examId, key) { const d = load(); if (d.starts) { delete d.starts[examId + '|' + key]; save(d); } },
    async createUser(u) { const d = load(); d.users ||= {}; if (d.users[u.username]) return false; d.users[u.username] = { ...u, createdAt: new Date().toISOString() }; save(d); return true; },
    async getUser(username) { return (load().users || {})[username] || null; },
    async listUsers() { return Object.values(load().users || {}); },
    async renameUser(username, name) { const d = load(); const u = (d.users || {})[username]; if (u) { u.name = name; save(d); } },
    async deleteUser(username) { const d = load(); delete (d.users || {})[username]; save(d); },
    async listSubmissions(examId) { return load().subs.filter((s) => s.examId === examId); },
  };
}

let cached;
export async function getStore() {
  if (cached) return cached;
  if (DB_URL) cached = await pgStore();
  else if (!ON_VERCEL) cached = fileStore();
  else throw noDb();
  return cached;
}
