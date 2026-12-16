import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createApp } from '../src/app.js';
import {
  evaluateAcademicRecord,
  getDepartmentReport,
  getMeritList,
  getOverallReport,
  updateAdmissionConfig,
} from '../src/admission.js';
import { hashPassword, verifyPassword, verifySessionToken, createSessionToken } from '../src/auth.js';
import {
  createApplication,
  createDepartment,
  createStudent,
  deleteDepartment,
  openDatabase,
  updateApplicationStatus,
  upsertAcademicRecord,
} from '../src/db.js';

function createTestServer() {
  const db = openDatabase(':memory:', { seed: true });
  const secret = 'test-secret-0123456789abcdef0123456789abcdef';
  const app = createApp({ db, sessionSecret: secret });
  const server = createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ db, server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _updateCookies(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (!value || raw.includes('Max-Age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  _cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async get(path) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'GET',
      redirect: 'manual',
      headers: this.cookies.size ? { Cookie: this._cookieHeader() } : {},
    });
    this._updateCookies(res);
    return { status: res.status, headers: res.headers, body: await res.text() };
  }

  async post(path, form = {}) {
    const body = new URLSearchParams(form).toString();
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: this.baseUrl,
        ...(this.cookies.size ? { Cookie: this._cookieHeader() } : {}),
      },
      body,
    });
    this._updateCookies(res);
    return { status: res.status, headers: res.headers, body: await res.text() };
  }
}

function extractCsrf(html) {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(match, 'Expected CSRF hidden input in page');
  return match[1];
}

test('password hashing and session signature verification', () => {
  const hashed = hashPassword('SecretPass1!');
  assert.equal(verifyPassword('SecretPass1!', hashed), true);
  assert.equal(verifyPassword('WrongPass', hashed), false);
  assert.notEqual(hashPassword('SecretPass1!'), hashed);

  const secret = 'my-secret-key';
  const token = createSessionToken({ role: 'student', id: 7 }, secret);
  const parsed = verifySessionToken(token, secret);
  assert.equal(parsed.role, 'student');
  assert.equal(parsed.id, 7);

  // Tampered token rejected
  assert.equal(verifySessionToken(`${token}x`, secret), null);
});

test('eligibility scoring, tie-breaking, seat limits, and FK constraints', () => {
  const db = openDatabase(':memory:', { seed: false });
  db.prepare(`
    INSERT INTO Admission_Config (config_id, active_cycle, min_ssc_gpa, min_hsc_gpa, min_total_gpa, ssc_weight, hsc_weight)
    VALUES (1, 'Spring 2027', 3.50, 3.50, 7.50, 50, 50)
  `).run();

  const dept = createDepartment(db, { department_name: 'Computer Science', total_seats: 1 });
  const deptUnused = createDepartment(db, { department_name: 'Architecture', total_seats: 10 });

  const s1 = createStudent(db, { name: 'Student One', email: 'one@test.com', phone: '01700000001', password: 'Password1!' });
  const s2 = createStudent(db, { name: 'Student Two', email: 'two@test.com', phone: '01700000002', password: 'Password1!' });
  const s3 = createStudent(db, { name: 'Student Three', email: 'three@test.com', phone: '01700000003', password: 'Password1!' });

  // Duplicate email blocked
  assert.throws(() => createStudent(db, { name: 'Dup', email: 'ONE@test.com', phone: '01700000009', password: 'Password1!' }));

  // Out-of-range GPA blocked
  assert.throws(() => upsertAcademicRecord(db, s1.student_id, { ssc_gpa: 5.5, hsc_gpa: 4.0 }));

  // Equal total weights (50/50) => both s1 and s2 score 90.00, s1 has higher HSC (5.0 vs 4.0) so ranks #1
  upsertAcademicRecord(db, s1.student_id, { ssc_gpa: 4.0, hsc_gpa: 5.0 });
  upsertAcademicRecord(db, s2.student_id, { ssc_gpa: 5.0, hsc_gpa: 4.0 });
  upsertAcademicRecord(db, s3.student_id, { ssc_gpa: 3.0, hsc_gpa: 4.5 }); // Ineligible (SSC < 3.50)

  const app1 = createApplication(db, { student_id: s1.student_id, department_id: dept.department_id });
  const app2 = createApplication(db, { student_id: s2.student_id, department_id: dept.department_id });
  const app3 = createApplication(db, { student_id: s3.student_id, department_id: dept.department_id });

  // Duplicate application blocked
  assert.throws(() => createApplication(db, { student_id: s1.student_id, department_id: dept.department_id }));

  const merit = getMeritList(db, { departmentId: dept.department_id, cycle: 'Spring 2027' });
  assert.equal(merit.length, 2);
  assert.equal(merit[0].application_id, app1);
  assert.equal(merit[0].merit_position, 1);
  assert.equal(merit[0].within_seat_capacity, 1);
  assert.equal(merit[1].application_id, app2);
  assert.equal(merit[1].merit_position, 2);
  assert.equal(merit[1].within_seat_capacity, 0);

  // Ineligible application cannot be approved
  assert.throws(() => updateApplicationStatus(db, app3, 'approved'), /Ineligible/);

  // Seat capacity = 1: approving app1 succeeds, approving app2 fails
  updateApplicationStatus(db, app1, 'approved');
  assert.throws(() => updateApplicationStatus(db, app2, 'approved'), /capacity/);

  // Department with applications cannot be deleted, unused department can
  assert.throws(() => deleteDepartment(db, dept.department_id), /existing|submitted applications/);
  deleteDepartment(db, deptUnused.department_id);

  // Lowering min_ssc_gpa dynamically makes s3 eligible
  updateAdmissionConfig(db, {
    active_cycle: 'Spring 2027',
    min_ssc_gpa: 3.0,
    min_hsc_gpa: 3.5,
    min_total_gpa: 7.0,
    ssc_weight: 50,
    hsc_weight: 50,
  });
  const meritAfter = getMeritList(db, { departmentId: dept.department_id, cycle: 'Spring 2027' });
  assert.equal(meritAfter.length, 3);

  const report = getDepartmentReport(db, 'Spring 2027');
  assert.equal(report[0].approved_count, 1);
  assert.equal(report[0].pending_count, 2);
  assert.equal(report[0].remaining_seats, 0);

  const overall = getOverallReport(db, 'Spring 2027');
  assert.equal(overall.total_students, 3);
  assert.equal(overall.total_applications, 3);

  // Check evaluateAcademicRecord directly
  const sample = evaluateAcademicRecord({ ssc_gpa: 4.5, hsc_gpa: 4.8 }, {
    min_ssc_gpa: 3.5,
    min_hsc_gpa: 3.5,
    min_total_gpa: 7.5,
    ssc_weight: 40,
    hsc_weight: 60,
  });
  assert.equal(sample.merit_score, 93.6);
  assert.equal(sample.eligibility_status, 'eligible');
  db.close();
});

test('end-to-end HTTP flows, auth guards, CSRF, and XSS escaping', async () => {
  const { db, server, baseUrl } = await createTestServer();
  try {
    const anon = new CookieClient(baseUrl);
    const home = await anon.get('/');
    assert.equal(home.status, 200);
    assert.match(home.body, /Smart University Admission Management System/);

    // Unauthenticated dashboard redirects to login
    const unauthDash = await anon.get('/student/dashboard');
    assert.equal(unauthDash.status, 303);
    assert.equal(unauthDash.headers.get('location'), '/login');

    // Register student with HTML special chars in name to verify XSS escaping
    const studentClient = new CookieClient(baseUrl);
    const reg = await studentClient.post('/register', {
      name: 'Nadia <script>alert(1)</script>',
      email: 'newstudent@example.com',
      phone: '01811223344',
      password: 'Password123!',
    });
    assert.equal(reg.status, 303);
    assert.equal(reg.headers.get('location'), '/student/dashboard');

    const dash1 = await studentClient.get('/student/dashboard');
    assert.equal(dash1.status, 200);
    assert.ok(!dash1.body.includes('<script>alert(1)</script>'), 'Raw script tag must be escaped');
    assert.ok(dash1.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    const csrf = extractCsrf(dash1.body);

    // CSRF rejection check
    const badCsrf = await studentClient.post('/student/academic', {
      _csrf: 'invalid-token',
      ssc_gpa: '4.5',
      hsc_gpa: '4.5',
    });
    assert.equal(badCsrf.status, 403);

    // Save academic record
    const acad = await studentClient.post('/student/academic', {
      _csrf: csrf,
      ssc_gpa: '4.80',
      hsc_gpa: '4.90',
    });
    assert.equal(acad.status, 303);

    // Student cannot access admin panel
    const crossRole = await studentClient.get('/admin/dashboard');
    assert.equal(crossRole.status, 403);

    // Submit application to English dept
    const eng = db.prepare("SELECT department_id FROM Departments WHERE department_name = 'English'").get();
    const applyRes = await studentClient.post('/student/apply', {
      _csrf: csrf,
      department_id: String(eng.department_id),
    });
    assert.equal(applyRes.status, 303);

    const dash2 = await studentClient.get('/student/dashboard');
    assert.match(dash2.body, /English/);
    assert.match(dash2.body, /97\.20/);

    // Update student profile
    const profRes = await studentClient.post('/student/profile', {
      _csrf: csrf,
      name: 'Nadia Karim',
      phone: '01811223399',
    });
    assert.equal(profRes.status, 303);

    // Withdraw pending application, verify removed, then re-apply
    const engApp = db
      .prepare("SELECT a.application_id FROM Applications a JOIN Students s ON s.student_id = a.student_id WHERE s.email = 'newstudent@example.com'")
      .get();
    const withdrawRes = await studentClient.post(`/student/applications/${engApp.application_id}/withdraw`, {
      _csrf: csrf,
    });
    assert.equal(withdrawRes.status, 303);
    assert.equal(
      db.prepare('SELECT 1 FROM Applications WHERE application_id = ?').get(engApp.application_id),
      undefined
    );

    const reapplyRes = await studentClient.post('/student/apply', {
      _csrf: csrf,
      department_id: String(eng.department_id),
    });
    assert.equal(reapplyRes.status, 303);

    // Admin login and approval
    const adminClient = new CookieClient(baseUrl);
    const adminLogin = await adminClient.post('/admin/login', {
      username: 'admin',
      password: 'Admin@1234',
    });
    assert.equal(adminLogin.status, 303);
    assert.equal(adminLogin.headers.get('location'), '/admin/dashboard');

    const adminDash = await adminClient.get('/admin/dashboard?q=newstudent@example.com');
    assert.equal(adminDash.status, 200);
    assert.match(adminDash.body, /Nadia Karim/);
    const adminCsrf = extractCsrf(adminDash.body);

    const appRow = db
      .prepare("SELECT a.application_id FROM Applications a JOIN Students s ON s.student_id = a.student_id WHERE s.email = 'newstudent@example.com'")
      .get();

    const approveRes = await adminClient.post(`/admin/applications/${appRow.application_id}/status`, {
      _csrf: adminCsrf,
      status: 'approved',
    });
    assert.equal(approveRes.status, 303);

    // Approved student cannot withdraw or edit academic record
    const blockedWithdraw = await studentClient.post(`/student/applications/${appRow.application_id}/withdraw`, {
      _csrf: csrf,
    });
    assert.equal(blockedWithdraw.status, 303);
    assert.ok(db.prepare('SELECT 1 FROM Applications WHERE application_id = ?').get(appRow.application_id));

    // Admin department CRUD via HTTP
    const deptCreate = await adminClient.post('/admin/departments', {
      _csrf: adminCsrf,
      department_name: 'Software Engineering',
      total_seats: '35',
    });
    assert.equal(deptCreate.status, 303);
    const swe = db.prepare("SELECT * FROM Departments WHERE department_name = 'Software Engineering'").get();
    assert.equal(swe.total_seats, 35);

    const deptUpdate = await adminClient.post(`/admin/departments/${swe.department_id}/update`, {
      _csrf: adminCsrf,
      department_name: 'Software Engineering (SWE)',
      total_seats: '45',
    });
    assert.equal(deptUpdate.status, 303);
    assert.equal(db.prepare('SELECT total_seats FROM Departments WHERE department_id = ?').get(swe.department_id).total_seats, 45);

    const deptDelete = await adminClient.post(`/admin/departments/${swe.department_id}/delete`, {
      _csrf: adminCsrf,
    });
    assert.equal(deptDelete.status, 303);
    assert.equal(db.prepare('SELECT 1 FROM Departments WHERE department_id = ?').get(swe.department_id), undefined);

    // Admin config update, recalculate, application delete, reports, and logout
    const cfgRes = await adminClient.post('/admin/config', {
      _csrf: adminCsrf,
      active_cycle: 'Spring 2027',
      min_ssc_gpa: '3.50',
      min_hsc_gpa: '3.50',
      min_total_gpa: '7.50',
      ssc_weight: '40',
      hsc_weight: '60',
    });
    assert.equal(cfgRes.status, 303);

    const recalcRes = await adminClient.post('/admin/recalculate', { _csrf: adminCsrf });
    assert.equal(recalcRes.status, 303);

    const delAppRes = await adminClient.post(`/admin/applications/${appRow.application_id}/delete`, {
      _csrf: adminCsrf,
    });
    assert.equal(delAppRes.status, 303);
    assert.equal(db.prepare('SELECT 1 FROM Applications WHERE application_id = ?').get(appRow.application_id), undefined);

    const deptPage = await adminClient.get('/admin/departments');
    assert.equal(deptPage.status, 200);
    assert.match(deptPage.body, /Department &amp; Seat Management/);

    const reportsRes = await adminClient.get('/admin/reports');
    assert.equal(reportsRes.status, 200);
    assert.match(reportsRes.body, /Department-Wise Application Summary/);

    const logoutRes = await adminClient.post('/logout', { _csrf: adminCsrf });
    assert.equal(logoutRes.status, 303);
    const afterLogout = await adminClient.get('/admin/dashboard');
    assert.equal(afterLogout.status, 303);
    assert.equal(afterLogout.headers.get('location'), '/admin/login');

    const meritPage = await anon.get('/merit-list');
    assert.equal(meritPage.status, 200);
    assert.match(meritPage.body, /Admission Merit List/);
    const cssAsset = await anon.get('/public/styles.css');
    assert.equal(cssAsset.status, 200);
    const jsAsset = await anon.get('/public/app.js');
    assert.equal(jsAsset.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
