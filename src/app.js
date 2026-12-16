import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  getSessionFromRequest,
  parseCookies,
  verifyCsrfToken,
  verifyPassword,
} from './auth.js';
import {
  evaluateAcademicRecord,
  getAdmissionConfig,
  getDepartmentReport,
  getMeritList,
  getOverallReport,
  recalculateAllResults,
  searchApplications,
  updateAdmissionConfig,
} from './admission.js';
import {
  createApplication,
  createDepartment,
  createStudent,
  deleteApplicationByAdmin,
  deleteDepartment,
  getAcademicRecord,
  getAdminById,
  getAdminByUsername,
  getStudentApplications,
  getStudentByEmail,
  getStudentById,
  listAdmissionCycles,
  listDepartments,
  updateApplicationStatus,
  updateDepartment,
  updateStudentProfile,
  upsertAcademicRecord,
  withdrawApplication,
} from './db.js';
import {
  renderAdminDashboard,
  renderAdminDepartmentsPage,
  renderAdminLoginPage,
  renderAdminReportsPage,
  renderHomePage,
  renderMeritListPage,
  renderRegisterPage,
  renderStudentDashboard,
  renderStudentLoginPage,
} from './views.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');
const FLASH_COOKIE = 'adm_flash';
const MAX_BODY_BYTES = 64 * 1024;

const STATIC_ASSETS = new Map([
  ['/public/styles.css', { content: readFileSync(resolve(PUBLIC_DIR, 'styles.css')), type: 'text/css; charset=utf-8' }],
  ['/public/app.js', { content: readFileSync(resolve(PUBLIC_DIR, 'app.js')), type: 'application/javascript; charset=utf-8' }],
]);

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' https://cdn.jsdelivr.net; script-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'"
  );
}

function sendHtml(res, statusCode, html, extraCookies = []) {
  applySecurityHeaders(res);
  if (extraCookies.length > 0) {
    res.setHeader('Set-Cookie', extraCookies);
  }
  res.writeHead(statusCode, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function redirect(res, location, cookies = []) {
  applySecurityHeaders(res);
  if (cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
  res.writeHead(303, { Location: location });
  res.end();
}

function buildFlashCookie(type, message) {
  const encoded = Buffer.from(JSON.stringify({ type, message }), 'utf8').toString('base64url');
  return `${FLASH_COOKIE}=${encoded}; HttpOnly; Path=/; SameSite=Lax; Max-Age=60`;
}

function readAndClearFlash(req) {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[FLASH_COOKIE];
  if (!raw) return { flash: null, clearCookie: null };
  const clearCookie = `${FLASH_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (parsed && typeof parsed.message === 'string') {
      return { flash: { type: parsed.type === 'error' ? 'error' : 'success', message: parsed.message }, clearCookie };
    }
  } catch {
    // Ignore malformed flash cookie
  }
  return { flash: null, clearCookie };
}

function readFormBody(req) {
  return new Promise((resolvePromise, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Request body too large.'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const params = new URLSearchParams(raw);
      const body = {};
      for (const [k, v] of params.entries()) {
        body[k] = v;
      }
      resolvePromise(body);
    });
    req.on('error', reject);
  });
}

function isSameOriginPost(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export function createApp({ db, sessionSecret }) {
  function resolveActiveSession(req) {
    const session = getSessionFromRequest(req, sessionSecret);
    if (!session) return null;
    if (session.role === 'student') {
      return getStudentById(db, session.id) ? session : null;
    }
    if (session.role === 'admin') {
      return getAdminById(db, session.id) ? session : null;
    }
    return null;
  }

  function requireRole(role, req, res) {
    const session = resolveActiveSession(req);
    if (!session) {
      redirect(res, role === 'admin' ? '/admin/login' : '/login', [
        buildFlashCookie('error', 'Please sign in to continue.'),
      ]);
      return null;
    }
    if (session.role !== role) {
      applySecurityHeaders(res);
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden: insufficient permissions.');
      return null;
    }
    return session;
  }

  return async function handleRequest(req, res) {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const path = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'GET' && STATIC_ASSETS.has(path)) {
        const asset = STATIC_ASSETS.get(path);
        applySecurityHeaders(res);
        res.writeHead(200, { 'Content-Type': asset.type, 'Cache-Control': 'no-cache' });
        res.end(asset.content);
        return;
      }

      if (method === 'POST' && !isSameOriginPost(req)) {
        applySecurityHeaders(res);
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Cross-origin POST rejected.');
        return;
      }

      const session = resolveActiveSession(req);

      if (method === 'GET') {
        const { flash, clearCookie } = readAndClearFlash(req);
        const extraCookies = clearCookie ? [clearCookie] : [];

        if (path === '/') {
          const config = getAdmissionConfig(db);
          const departments = listDepartments(db);
          const report = getOverallReport(db, config.active_cycle);
          sendHtml(res, 200, renderHomePage({ session, flash, config, departments, report }), extraCookies);
          return;
        }

        if (path === '/merit-list') {
          const config = getAdmissionConfig(db);
          const departmentId = url.searchParams.get('department_id') || '';
          const cycle = url.searchParams.has('cycle')
            ? url.searchParams.get('cycle') || ''
            : config.active_cycle;
          const rows = getMeritList(db, { departmentId, cycle });
          const departments = listDepartments(db);
          const cycles = listAdmissionCycles(db);
          sendHtml(
            res,
            200,
            renderMeritListPage({
              session,
              flash,
              rows,
              departments,
              cycles,
              filters: { departmentId, cycle },
              config,
            }),
            extraCookies
          );
          return;
        }

        if (path === '/register') {
          if (session?.role === 'student') {
            redirect(res, '/student/dashboard', extraCookies);
            return;
          }
          sendHtml(res, 200, renderRegisterPage({ session, flash }), extraCookies);
          return;
        }

        if (path === '/login') {
          if (session?.role === 'student') {
            redirect(res, '/student/dashboard', extraCookies);
            return;
          }
          sendHtml(res, 200, renderStudentLoginPage({ session, flash }), extraCookies);
          return;
        }

        if (path === '/admin/login') {
          if (session?.role === 'admin') {
            redirect(res, '/admin/dashboard', extraCookies);
            return;
          }
          sendHtml(res, 200, renderAdminLoginPage({ session, flash }), extraCookies);
          return;
        }

        if (path === '/student/dashboard') {
          const active = requireRole('student', req, res);
          if (!active) return;
          const student = getStudentById(db, active.id);
          const academicRecord = getAcademicRecord(db, active.id);
          const applications = getStudentApplications(db, active.id);
          const departments = listDepartments(db);
          const config = getAdmissionConfig(db);
          const previewResult = academicRecord ? evaluateAcademicRecord(academicRecord, config) : null;
          sendHtml(
            res,
            200,
            renderStudentDashboard({
              session: active,
              flash,
              student,
              academicRecord,
              applications,
              departments,
              config,
              previewResult,
            }),
            extraCookies
          );
          return;
        }

        if (path === '/admin/dashboard') {
          const active = requireRole('admin', req, res);
          if (!active) return;
          const config = getAdmissionConfig(db);
          const filters = {
            query: url.searchParams.get('q') || '',
            departmentId: url.searchParams.get('department_id') || '',
            status: url.searchParams.get('status') || '',
            eligibility: url.searchParams.get('eligibility') || '',
            cycle: url.searchParams.get('cycle') || '',
          };
          const applications = searchApplications(db, filters);
          const departments = listDepartments(db);
          const cycles = listAdmissionCycles(db);
          const report = getOverallReport(db, filters.cycle || null);
          sendHtml(
            res,
            200,
            renderAdminDashboard({
              session: active,
              flash,
              applications,
              departments,
              cycles,
              filters,
              config,
              report,
            }),
            extraCookies
          );
          return;
        }

        if (path === '/admin/departments') {
          const active = requireRole('admin', req, res);
          if (!active) return;
          const departments = listDepartments(db);
          sendHtml(
            res,
            200,
            renderAdminDepartmentsPage({ session: active, flash, departments }),
            extraCookies
          );
          return;
        }

        if (path === '/admin/reports') {
          const active = requireRole('admin', req, res);
          if (!active) return;
          const selectedCycle = url.searchParams.get('cycle') || '';
          const overall = getOverallReport(db, selectedCycle);
          const departmentRows = getDepartmentReport(db, selectedCycle);
          const cycles = listAdmissionCycles(db);
          sendHtml(
            res,
            200,
            renderAdminReportsPage({
              session: active,
              flash,
              overall,
              departmentRows,
              cycles,
              selectedCycle,
            }),
            extraCookies
          );
          return;
        }
      }

      if (method === 'POST') {
        const body = await readFormBody(req);

        if (path === '/logout') {
          if (session && !verifyCsrfToken(session, body._csrf)) {
            applySecurityHeaders(res);
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid CSRF token.');
            return;
          }
          redirect(res, '/', [buildClearSessionCookie(), buildFlashCookie('success', 'You have signed out.')]);
          return;
        }

        if (path === '/register') {
          try {
            const student = createStudent(db, body);
            const cookie = buildSessionCookie({ role: 'student', id: student.student_id }, sessionSecret);
            redirect(res, '/student/dashboard', [
              cookie,
              buildFlashCookie('success', 'Account created! Next, enter your SSC and HSC academic details.'),
            ]);
          } catch (err) {
            sendHtml(
              res,
              400,
              renderRegisterPage({
                session,
                values: { name: body.name, email: body.email, phone: body.phone },
                error: err.message,
              })
            );
          }
          return;
        }

        if (path === '/login') {
          const student = getStudentByEmail(db, body.email);
          if (!student || !verifyPassword(body.password, student.password_hash)) {
            sendHtml(
              res,
              400,
              renderStudentLoginPage({
                session,
                values: { email: body.email },
                error: 'Invalid email address or password.',
              })
            );
            return;
          }
          const cookie = buildSessionCookie({ role: 'student', id: student.student_id }, sessionSecret);
          redirect(res, '/student/dashboard', [cookie, buildFlashCookie('success', `Welcome back, ${student.name}.`)]);
          return;
        }

        if (path === '/admin/login') {
          const admin = getAdminByUsername(db, body.username);
          if (!admin || !verifyPassword(body.password, admin.password_hash)) {
            sendHtml(
              res,
              400,
              renderAdminLoginPage({
                session,
                values: { username: body.username },
                error: 'Invalid administrator username or password.',
              })
            );
            return;
          }
          const cookie = buildSessionCookie({ role: 'admin', id: admin.admin_id }, sessionSecret);
          redirect(res, '/admin/dashboard', [cookie, buildFlashCookie('success', 'Signed in to Administrator Panel.')]);
          return;
        }

        // Authenticated Student POST routes
        if (path.startsWith('/student/')) {
          const active = requireRole('student', req, res);
          if (!active) return;
          if (!verifyCsrfToken(active, body._csrf)) {
            applySecurityHeaders(res);
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid CSRF token.');
            return;
          }

          try {
            if (path === '/student/profile') {
              updateStudentProfile(db, active.id, body);
              redirect(res, '/student/dashboard', [buildFlashCookie('success', 'Profile details updated.')]);
              return;
            }
            if (path === '/student/academic') {
              upsertAcademicRecord(db, active.id, body);
              redirect(res, '/student/dashboard', [
                buildFlashCookie('success', 'Academic record saved and eligibility recalculated.'),
              ]);
              return;
            }
            if (path === '/student/apply') {
              createApplication(db, { student_id: active.id, department_id: body.department_id });
              redirect(res, '/student/dashboard', [
                buildFlashCookie('success', 'Application submitted successfully!'),
              ]);
              return;
            }
            const withdrawMatch = path.match(/^\/student\/applications\/(\d+)\/withdraw$/);
            if (withdrawMatch) {
              withdrawApplication(db, withdrawMatch[1], active.id);
              redirect(res, '/student/dashboard', [
                buildFlashCookie('success', 'Pending application withdrawn.'),
              ]);
              return;
            }
          } catch (err) {
            redirect(res, '/student/dashboard', [buildFlashCookie('error', err.message)]);
            return;
          }
        }

        // Authenticated Admin POST routes
        if (path.startsWith('/admin/')) {
          const active = requireRole('admin', req, res);
          if (!active) return;
          if (!verifyCsrfToken(active, body._csrf)) {
            applySecurityHeaders(res);
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid CSRF token.');
            return;
          }

          if (path === '/admin/recalculate') {
            const summary = recalculateAllResults(db);
            redirect(res, '/admin/dashboard', [
              buildFlashCookie(
                'success',
                `Recalculated ${summary.total_evaluated} applications (${summary.eligible_count} eligible, ${summary.ineligible_count} ineligible).`
              ),
            ]);
            return;
          }

          if (path === '/admin/config') {
            try {
              const summary = updateAdmissionConfig(db, body);
              redirect(res, '/admin/dashboard', [
                buildFlashCookie(
                  'success',
                  `Criteria updated and ${summary.total_evaluated} applications re-evaluated.`
                ),
              ]);
            } catch (err) {
              redirect(res, '/admin/dashboard', [buildFlashCookie('error', err.message)]);
            }
            return;
          }

          const appStatusMatch = path.match(/^\/admin\/applications\/(\d+)\/status$/);
          if (appStatusMatch) {
            try {
              updateApplicationStatus(db, appStatusMatch[1], body.status);
              redirect(res, '/admin/dashboard', [
                buildFlashCookie('success', `Application #${appStatusMatch[1]} status updated to ${body.status}.`),
              ]);
            } catch (err) {
              redirect(res, '/admin/dashboard', [buildFlashCookie('error', err.message)]);
            }
            return;
          }

          const appDeleteMatch = path.match(/^\/admin\/applications\/(\d+)\/delete$/);
          if (appDeleteMatch) {
            try {
              deleteApplicationByAdmin(db, appDeleteMatch[1]);
              redirect(res, '/admin/dashboard', [
                buildFlashCookie('success', `Application #${appDeleteMatch[1]} deleted.`),
              ]);
            } catch (err) {
              redirect(res, '/admin/dashboard', [buildFlashCookie('error', err.message)]);
            }
            return;
          }

          if (path === '/admin/departments') {
            try {
              const created = createDepartment(db, body);
              redirect(res, '/admin/departments', [
                buildFlashCookie('success', `Department "${created.department_name}" created.`),
              ]);
            } catch (err) {
              redirect(res, '/admin/departments', [buildFlashCookie('error', err.message)]);
            }
            return;
          }

          const deptUpdateMatch = path.match(/^\/admin\/departments\/(\d+)\/update$/);
          if (deptUpdateMatch) {
            try {
              const updated = updateDepartment(db, deptUpdateMatch[1], body);
              redirect(res, '/admin/departments', [
                buildFlashCookie('success', `Updated "${updated.department_name}" (${updated.total_seats} seats).`),
              ]);
            } catch (err) {
              redirect(res, '/admin/departments', [buildFlashCookie('error', err.message)]);
            }
            return;
          }

          const deptDeleteMatch = path.match(/^\/admin\/departments\/(\d+)\/delete$/);
          if (deptDeleteMatch) {
            try {
              deleteDepartment(db, deptDeleteMatch[1]);
              redirect(res, '/admin/departments', [buildFlashCookie('success', 'Department deleted.')]);
            } catch (err) {
              redirect(res, '/admin/departments', [buildFlashCookie('error', err.message)]);
            }
            return;
          }
        }
      }

      applySecurityHeaders(res);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
    } catch (err) {
      const code = err?.statusCode === 413 ? 413 : 500;
      console.error(err);
      applySecurityHeaders(res);
      res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(code === 413 ? 'Payload Too Large' : 'Internal Server Error');
    }
  };
}
