import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.js';
import { getAdmissionConfig, recalculateAllResults, withTransaction } from './admission.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, '..', 'db', 'schema.sql');

export function openDatabase(dbPath = resolve(__dirname, '..', 'data', 'admission.db'), { seed = true } = {}) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  if (seed) {
    seedInitialData(db);
  }
  return db;
}

function seedInitialData(db) {
  const configCount = db.prepare('SELECT COUNT(*) AS cnt FROM Admission_Config').get().cnt;
  if (configCount === 0) {
    db.prepare(`
      INSERT INTO Admission_Config (config_id, active_cycle, min_ssc_gpa, min_hsc_gpa, min_total_gpa, ssc_weight, hsc_weight)
      VALUES (1, 'Spring 2027', 3.50, 3.50, 7.50, 40, 60)
    `).run();
  }

  const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM Admins').get().cnt;
  if (adminCount === 0) {
    db.prepare('INSERT INTO Admins (username, password_hash) VALUES (?, ?)').run(
      'admin',
      hashPassword('Admin@1234')
    );
  }

  const deptCount = db.prepare('SELECT COUNT(*) AS cnt FROM Departments').get().cnt;
  if (deptCount === 0) {
    const insertDept = db.prepare('INSERT INTO Departments (department_name, total_seats) VALUES (?, ?)');
    insertDept.run('Computer Science & Engineering (CSE)', 60);
    insertDept.run('Electrical & Electronic Engineering (EEE)', 40);
    insertDept.run('Business Administration (BBA)', 50);
    insertDept.run('English', 30);
  }

  const studentCount = db.prepare('SELECT COUNT(*) AS cnt FROM Students').get().cnt;
  if (studentCount === 0) {
    withTransaction(db, () => {
      const insertStudent = db.prepare(
        'INSERT INTO Students (name, email, phone, password_hash) VALUES (?, ?, ?, ?)'
      );
      const insertRecord = db.prepare(
        'INSERT INTO Academic_Records (student_id, ssc_gpa, hsc_gpa) VALUES (?, ?, ?)'
      );
      const insertApp = db.prepare(
        'INSERT INTO Applications (student_id, department_id, admission_cycle, apply_date, status) VALUES (?, ?, ?, ?, ?)'
      );

      const defaultPass = hashPassword('Student@1234');
      const s1 = Number(insertStudent.run('Ayesha Rahman', 'ayesha@example.com', '01711000101', defaultPass).lastInsertRowid);
      const s2 = Number(insertStudent.run('Tanvir Hasan', 'tanvir@example.com', '01711000102', defaultPass).lastInsertRowid);
      const s3 = Number(insertStudent.run('Nadia Islam', 'nadia@example.com', '01711000103', defaultPass).lastInsertRowid);
      const s4 = Number(insertStudent.run('Rafiq Ahmed', 'rafiq@example.com', '01711000104', defaultPass).lastInsertRowid);

      // Tie-break demonstration: s1 (4.70 SSC, 4.90 HSC => 96.40) vs s2 (5.00 SSC, 4.70 HSC => 96.40) -> s1 wins via higher HSC GPA
      insertRecord.run(s1, 4.70, 4.90);
      insertRecord.run(s2, 5.00, 4.70);
      insertRecord.run(s3, 4.50, 4.50);
      insertRecord.run(s4, 3.20, 3.80); // Ineligible (SSC < 3.50 and combined < 7.50)

      const cse = db.prepare("SELECT department_id FROM Departments WHERE department_name LIKE '%CSE%'").get().department_id;
      const eee = db.prepare("SELECT department_id FROM Departments WHERE department_name LIKE '%EEE%'").get().department_id;
      const bba = db.prepare("SELECT department_id FROM Departments WHERE department_name LIKE '%BBA%'").get().department_id;

      insertApp.run(s1, cse, 'Spring 2027', '2026-12-01 09:30:00', 'approved');
      insertApp.run(s2, cse, 'Spring 2027', '2026-12-02 10:15:00', 'pending');
      insertApp.run(s3, eee, 'Spring 2027', '2026-12-03 11:00:00', 'pending');
      insertApp.run(s4, bba, 'Spring 2027', '2026-12-04 14:20:00', 'rejected');
    });
    recalculateAllResults(db);
  }
}

function validateEmail(email) {
  const cleaned = String(email ?? '').trim().toLowerCase();
  if (!cleaned || cleaned.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    throw new Error('Please enter a valid email address.');
  }
  return cleaned;
}

function validatePhone(phone) {
  const cleaned = String(phone ?? '').trim();
  if (!/^[+\d\s\-()]{6,20}$/.test(cleaned)) {
    throw new Error('Please enter a valid phone number (6-20 characters).');
  }
  return cleaned;
}

function validateName(name) {
  const cleaned = String(name ?? '').trim();
  if (cleaned.length < 2 || cleaned.length > 120) {
    throw new Error('Full name must be between 2 and 120 characters.');
  }
  return cleaned;
}

function validateGpa(value, label) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 5) {
    throw new Error(`${label} must be a number between 0.00 and 5.00.`);
  }
  return Math.round(num * 100) / 100;
}

export function createStudent(db, { name, email, phone, password }) {
  const cleanName = validateName(name);
  const cleanEmail = validateEmail(email);
  const cleanPhone = validatePhone(phone);
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new Error('Password must be between 8 and 128 characters.');
  }

  const existing = db.prepare('SELECT student_id FROM Students WHERE email = ?').get(cleanEmail);
  if (existing) {
    throw new Error('An account with this email already exists.');
  }

  const info = db.prepare(
    'INSERT INTO Students (name, email, phone, password_hash) VALUES (?, ?, ?, ?)'
  ).run(cleanName, cleanEmail, cleanPhone, hashPassword(password));

  return getStudentById(db, Number(info.lastInsertRowid));
}

export function getStudentByEmail(db, email) {
  const cleaned = String(email ?? '').trim().toLowerCase();
  return db.prepare('SELECT * FROM Students WHERE email = ?').get(cleaned);
}

export function getStudentById(db, studentId) {
  return db.prepare(
    'SELECT student_id, name, email, phone, created_at FROM Students WHERE student_id = ?'
  ).get(studentId);
}

export function updateStudentProfile(db, studentId, { name, phone }) {
  const cleanName = validateName(name);
  const cleanPhone = validatePhone(phone);
  const info = db.prepare('UPDATE Students SET name = ?, phone = ? WHERE student_id = ?').run(
    cleanName,
    cleanPhone,
    studentId
  );
  if (info.changes === 0) throw new Error('Student account not found.');
  return getStudentById(db, studentId);
}

export function getAcademicRecord(db, studentId) {
  return db.prepare('SELECT * FROM Academic_Records WHERE student_id = ?').get(studentId);
}

export function upsertAcademicRecord(db, studentId, { ssc_gpa, hsc_gpa }) {
  const ssc = validateGpa(ssc_gpa, 'SSC GPA');
  const hsc = validateGpa(hsc_gpa, 'HSC GPA');

  const hasApproved = db.prepare(
    "SELECT 1 FROM Applications WHERE student_id = ? AND status = 'approved' LIMIT 1"
  ).get(studentId);
  if (hasApproved) {
    throw new Error('Academic records cannot be edited after an application has been approved.');
  }

  db.prepare(`
    INSERT INTO Academic_Records (student_id, ssc_gpa, hsc_gpa, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(student_id) DO UPDATE SET
      ssc_gpa = excluded.ssc_gpa,
      hsc_gpa = excluded.hsc_gpa,
      updated_at = datetime('now')
  `).run(studentId, ssc, hsc);

  recalculateAllResults(db);
  return getAcademicRecord(db, studentId);
}

export function listDepartments(db) {
  return db.prepare(`
    SELECT
      d.department_id,
      d.department_name,
      d.total_seats,
      COUNT(a.application_id) AS application_count,
      COALESCE(SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END), 0) AS approved_count
    FROM Departments d
    LEFT JOIN Applications a ON a.department_id = d.department_id
    GROUP BY d.department_id, d.department_name, d.total_seats
    ORDER BY d.department_name ASC
  `).all();
}

export function createDepartment(db, { department_name, total_seats }) {
  const cleanName = String(department_name ?? '').trim();
  const seats = Number(total_seats);
  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('Department name must be between 2 and 100 characters.');
  }
  if (!Number.isInteger(seats) || seats <= 0 || seats > 10000) {
    throw new Error('Total seats must be a positive whole number (1-10000).');
  }

  const dup = db.prepare('SELECT 1 FROM Departments WHERE lower(department_name) = lower(?)').get(cleanName);
  if (dup) {
    throw new Error('A department with this name already exists.');
  }

  const info = db.prepare('INSERT INTO Departments (department_name, total_seats) VALUES (?, ?)').run(cleanName, seats);
  return db.prepare('SELECT * FROM Departments WHERE department_id = ?').get(Number(info.lastInsertRowid));
}

export function updateDepartment(db, departmentId, { department_name, total_seats }) {
  const id = Number(departmentId);
  const cleanName = String(department_name ?? '').trim();
  const seats = Number(total_seats);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid department ID.');
  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('Department name must be between 2 and 100 characters.');
  }
  if (!Number.isInteger(seats) || seats <= 0 || seats > 10000) {
    throw new Error('Total seats must be a positive whole number (1-10000).');
  }

  const dept = db.prepare('SELECT * FROM Departments WHERE department_id = ?').get(id);
  if (!dept) throw new Error('Department not found.');

  const dup = db.prepare(
    'SELECT 1 FROM Departments WHERE lower(department_name) = lower(?) AND department_id != ?'
  ).get(cleanName, id);
  if (dup) throw new Error('Another department already uses this name.');

  const approvedCount = db.prepare(
    "SELECT COUNT(*) AS cnt FROM Applications WHERE department_id = ? AND status = 'approved'"
  ).get(id).cnt;
  if (seats < approvedCount) {
    throw new Error(`Cannot reduce total seats below ${approvedCount} already approved applications.`);
  }

  db.prepare('UPDATE Departments SET department_name = ?, total_seats = ? WHERE department_id = ?').run(
    cleanName,
    seats,
    id
  );
  return db.prepare('SELECT * FROM Departments WHERE department_id = ?').get(id);
}

export function deleteDepartment(db, departmentId) {
  const id = Number(departmentId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid department ID.');

  const appCount = db.prepare('SELECT COUNT(*) AS cnt FROM Applications WHERE department_id = ?').get(id).cnt;
  if (appCount > 0) {
    throw new Error('Cannot delete a department that has submitted applications.');
  }

  const info = db.prepare('DELETE FROM Departments WHERE department_id = ?').run(id);
  if (info.changes === 0) throw new Error('Department not found.');
}

export function createApplication(db, { student_id, department_id }) {
  const deptId = Number(department_id);
  if (!Number.isInteger(deptId) || deptId <= 0) throw new Error('Please select a valid department.');

  const dept = db.prepare('SELECT * FROM Departments WHERE department_id = ?').get(deptId);
  if (!dept) throw new Error('Selected department does not exist.');

  const record = getAcademicRecord(db, student_id);
  if (!record) {
    throw new Error('Please save your SSC and HSC academic results before submitting an application.');
  }

  const config = getAdmissionConfig(db);
  const existing = db.prepare(
    'SELECT application_id FROM Applications WHERE student_id = ? AND department_id = ? AND admission_cycle = ?'
  ).get(student_id, deptId, config.active_cycle);
  if (existing) {
    throw new Error(`You have already applied to ${dept.department_name} for ${config.active_cycle}.`);
  }

  const info = db.prepare(
    'INSERT INTO Applications (student_id, department_id, admission_cycle) VALUES (?, ?, ?)'
  ).run(student_id, deptId, config.active_cycle);

  recalculateAllResults(db);
  return Number(info.lastInsertRowid);
}

export function getStudentApplications(db, studentId) {
  return db.prepare(`
    SELECT
      a.application_id,
      a.department_id,
      a.admission_cycle,
      a.apply_date,
      a.status,
      d.department_name,
      d.total_seats,
      r.merit_score,
      r.merit_position,
      r.eligibility_status
    FROM Applications a
    INNER JOIN Departments d ON d.department_id = a.department_id
    LEFT JOIN Admission_Results r ON r.application_id = a.application_id
    WHERE a.student_id = ?
    ORDER BY a.apply_date DESC, a.application_id DESC
  `).all(studentId);
}

export function withdrawApplication(db, applicationId, studentId) {
  const appId = Number(applicationId);
  if (!Number.isInteger(appId) || appId <= 0) throw new Error('Invalid application ID.');

  const app = db.prepare('SELECT * FROM Applications WHERE application_id = ? AND student_id = ?').get(appId, studentId);
  if (!app) throw new Error('Application not found.');
  if (app.status !== 'pending') {
    throw new Error('Only pending applications can be withdrawn.');
  }

  db.prepare('DELETE FROM Applications WHERE application_id = ? AND student_id = ?').run(appId, studentId);
  recalculateAllResults(db);
}

export function updateApplicationStatus(db, applicationId, newStatus) {
  const appId = Number(applicationId);
  if (!Number.isInteger(appId) || appId <= 0) throw new Error('Invalid application ID.');
  if (!['pending', 'approved', 'rejected'].includes(newStatus)) {
    throw new Error('Status must be pending, approved, or rejected.');
  }

  return withTransaction(db, () => {
    const app = db.prepare(`
      SELECT
        a.application_id,
        a.department_id,
        a.status,
        d.department_name,
        d.total_seats,
        r.eligibility_status
      FROM Applications a
      INNER JOIN Departments d ON d.department_id = a.department_id
      LEFT JOIN Admission_Results r ON r.application_id = a.application_id
      WHERE a.application_id = ?
    `).get(appId);

    if (!app) throw new Error('Application not found.');

    if (newStatus === 'approved' && app.status !== 'approved') {
      if (app.eligibility_status !== 'eligible') {
        throw new Error('Ineligible applications cannot be approved under current criteria.');
      }
      const approvedCount = db.prepare(
        "SELECT COUNT(*) AS cnt FROM Applications WHERE department_id = ? AND status = 'approved'"
      ).get(app.department_id).cnt;
      if (approvedCount >= app.total_seats) {
        throw new Error(`Cannot approve: ${app.department_name} has reached its capacity of ${app.total_seats} seats.`);
      }
    }

    db.prepare('UPDATE Applications SET status = ? WHERE application_id = ?').run(newStatus, appId);
    return appId;
  });
}

export function deleteApplicationByAdmin(db, applicationId) {
  const appId = Number(applicationId);
  if (!Number.isInteger(appId) || appId <= 0) throw new Error('Invalid application ID.');

  const info = db.prepare('DELETE FROM Applications WHERE application_id = ?').run(appId);
  if (info.changes === 0) throw new Error('Application not found.');
  recalculateAllResults(db);
}

export function getAdminByUsername(db, username) {
  const cleaned = String(username ?? '').trim();
  return db.prepare('SELECT * FROM Admins WHERE username = ?').get(cleaned);
}

export function getAdminById(db, adminId) {
  return db.prepare('SELECT admin_id, username, created_at FROM Admins WHERE admin_id = ?').get(adminId);
}

export function listAdmissionCycles(db) {
  const rows = db.prepare('SELECT DISTINCT admission_cycle FROM Applications ORDER BY admission_cycle DESC').all();
  const config = getAdmissionConfig(db);
  const cycles = new Set(rows.map((r) => r.admission_cycle));
  if (config?.active_cycle) cycles.add(config.active_cycle);
  return [...cycles];
}
