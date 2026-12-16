export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatGpa(val) {
  if (val == null || Number.isNaN(Number(val))) return '—';
  return Number(val).toFixed(2);
}

function statusBadge(status) {
  const map = {
    approved: 'bg-success',
    pending: 'bg-warning text-dark',
    rejected: 'bg-danger',
    eligible: 'bg-success-subtle text-success-emphasis border border-success-subtle',
    ineligible: 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle',
  };
  const cls = map[status] || 'bg-secondary';
  return `<span class="badge ${cls} text-capitalize">${escapeHtml(status)}</span>`;
}

function colVarStyle(labels) {
  return labels
    .map((label, idx) => `--col-${idx + 2}: "${escapeHtml(label)}"`)
    .join('; ');
}

function renderLayout({ title, activePath = '', session = null, flash = null, content }) {
  const navLinks = [
    { href: '/', label: 'Overview' },
    { href: '/merit-list', label: 'Merit List' },
  ];

  if (session?.role === 'student') {
    navLinks.push({ href: '/student/dashboard', label: 'Student Dashboard' });
  } else if (session?.role === 'admin') {
    navLinks.push(
      { href: '/admin/dashboard', label: 'Admin Applications' },
      { href: '/admin/departments', label: 'Departments & Seats' },
      { href: '/admin/reports', label: 'Reports' }
    );
  } else {
    navLinks.push(
      { href: '/register', label: 'Student Register' },
      { href: '/login', label: 'Student Login' },
      { href: '/admin/login', label: 'Admin Login' }
    );
  }

  const navItemsHtml = navLinks
    .map((item) => {
      const active = activePath === item.href ? 'active fw-semibold' : '';
      return `<li class="nav-item"><a class="nav-link ${active}" href="${item.href}"${activePath === item.href ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a></li>`;
    })
    .join('');

  const logoutHtml = session
    ? `<form method="POST" action="/logout" class="d-flex ms-lg-3 mt-2 mt-lg-0">
        <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
        <button type="submit" class="btn btn-outline-light btn-sm">Sign Out</button>
      </form>`
    : '';

  const flashHtml = flash
    ? `<div class="alert alert-${flash.type === 'error' ? 'danger' : 'success'} alert-dismissible fade show" role="alert">
        ${escapeHtml(flash.message)}
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} | Smart University Admission</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH" crossorigin="anonymous">
  <link rel="stylesheet" href="/public/styles.css">
</head>
<body>
  <header>
    <nav class="navbar navbar-expand-lg navbar-dark site-navbar shadow-sm" aria-label="Main navigation">
      <div class="container">
        <a class="navbar-brand fw-bold" href="/">Smart Admission System</a>
        <button type="button" class="navbar-toggler" data-nav-toggle aria-controls="primary-nav" aria-expanded="false" aria-label="Toggle navigation">
          <span class="navbar-toggler-icon"></span>
        </button>
        <div class="collapse navbar-collapse" id="primary-nav">
          <ul class="navbar-nav me-auto mb-2 mb-lg-0">
            ${navItemsHtml}
          </ul>
          ${logoutHtml}
        </div>
      </div>
    </nav>
  </header>

  <main class="container py-4">
    ${flashHtml}
    ${content}
  </main>

  <footer class="border-top bg-white py-3 mt-auto">
    <div class="container d-flex flex-wrap justify-content-between gap-2 small text-muted">
      <span>Smart University Admission Management System (CSE 224 DBMS Prototype)</span>
      <span>Metropolitan University • Documented academic rules for demonstration only</span>
    </div>
  </footer>

  <dialog id="confirm-dialog" class="confirm-dialog" closedby="any" aria-labelledby="confirm-dialog-title">
    <h2 id="confirm-dialog-title" class="h5 mb-2">Confirm action</h2>
    <p id="confirm-dialog-message" class="text-secondary mb-4">Are you sure you want to continue?</p>
    <form method="dialog" class="d-flex justify-content-end gap-2">
      <button type="submit" value="cancel" class="btn btn-outline-secondary" autofocus>Cancel</button>
      <button id="confirm-dialog-submit" type="submit" value="confirm" class="btn btn-danger">Confirm</button>
    </form>
  </dialog>

  <script src="/public/app.js" defer></script>
</body>
</html>`;
}

export function renderHomePage({ session, flash, config, departments, report }) {
  const deptRows = departments
    .map((d) => {
      const remaining = Math.max(0, d.total_seats - d.approved_count);
      return `<tr>
        <th scope="row">${escapeHtml(d.department_name)}</th>
        <td>${d.total_seats}</td>
        <td>${d.application_count}</td>
        <td>${d.approved_count}</td>
        <td><span class="badge ${remaining > 0 ? 'bg-primary-subtle text-primary-emphasis' : 'bg-secondary'}">${remaining} available</span></td>
      </tr>`;
    })
    .join('');

  const ctaHtml =
    session?.role === 'student'
      ? `<a href="/student/dashboard" class="btn btn-light fw-semibold">Go to Student Dashboard</a>`
      : session?.role === 'admin'
        ? `<a href="/admin/dashboard" class="btn btn-light fw-semibold">Go to Admin Panel</a>`
        : `<a href="/register" class="btn btn-light fw-semibold">Apply Now (Student Register)</a>
           <a href="/login" class="btn btn-outline-light">Student Login</a>`;

  const content = `
    <section class="hero-banner p-4 p-md-5 mb-4 shadow-sm">
      <div class="row align-items-center g-4">
        <div class="col-lg-8">
          <span class="badge bg-light text-dark mb-2">Active Cycle: ${escapeHtml(config.active_cycle)}</span>
          <h1 class="display-6 fw-bold mb-3">Smart University Admission Management System</h1>
          <p class="lead mb-4">Centralized online admission portal for student applications, automated eligibility checking, department seat tracking, and merit list generation.</p>
          <div class="d-flex flex-wrap gap-2">
            ${ctaHtml}
            <a href="/merit-list" class="btn btn-outline-light">View Merit List</a>
          </div>
        </div>
        <div class="col-lg-4">
          <div class="bg-white text-dark rounded-3 p-3 shadow-sm">
            <h2 class="h6 text-uppercase text-muted mb-3">Current Admission Snapshot</h2>
            <dl class="row mb-0 small">
              <dt class="col-7">Departments</dt><dd class="col-5 text-end fw-semibold">${report.total_departments}</dd>
              <dt class="col-7">Total Seat Capacity</dt><dd class="col-5 text-end fw-semibold">${report.total_seats}</dd>
              <dt class="col-7">Total Applications</dt><dd class="col-5 text-end fw-semibold">${report.total_applications}</dd>
              <dt class="col-7">Eligible Candidates</dt><dd class="col-5 text-end fw-semibold">${report.eligible_count}</dd>
            </dl>
          </div>
        </div>
      </div>
    </section>

    <section class="row g-4 mb-4">
      <div class="col-md-6">
        <div class="card h-100 shadow-sm border-0">
          <div class="card-body">
            <h2 class="h5 card-title mb-3">Configurable Eligibility Criteria</h2>
            <ul class="list-group list-group-flush small">
              <li class="list-group-item d-flex justify-content-between px-0">
                <span>Minimum SSC GPA</span>
                <strong>${formatGpa(config.min_ssc_gpa)} / 5.00</strong>
              </li>
              <li class="list-group-item d-flex justify-content-between px-0">
                <span>Minimum HSC GPA</span>
                <strong>${formatGpa(config.min_hsc_gpa)} / 5.00</strong>
              </li>
              <li class="list-group-item d-flex justify-content-between px-0">
                <span>Minimum Combined GPA (SSC + HSC)</span>
                <strong>${formatGpa(config.min_total_gpa)} / 10.00</strong>
              </li>
            </ul>
          </div>
        </div>
      </div>
      <div class="col-md-6">
        <div class="card h-100 shadow-sm border-0">
          <div class="card-body">
            <h2 class="h5 card-title mb-3">Sample Merit Scoring &amp; Tie-Breaking Rule</h2>
            <p class="small mb-2">
              <strong>Merit Score (0–100):</strong>
              <code>((SSC / 5) &times; ${escapeHtml(config.ssc_weight)} + (HSC / 5) &times; ${escapeHtml(config.hsc_weight)}) &times; (100 / ${escapeHtml(Number(config.ssc_weight) + Number(config.hsc_weight))})</code>
            </p>
            <p class="small text-secondary mb-0">
              <strong>Tie-breaking order per department:</strong> Highest Merit Score &rarr; Higher HSC GPA &rarr; Higher SSC GPA &rarr; Earlier Application Timestamp.
            </p>
          </div>
        </div>
      </div>
    </section>

    <section>
      <div tabindex="0" role="region" aria-labelledby="home-dept-caption" class="table-wrapper shadow-sm">
        <table class="table table-hover align-middle data-table" style="${colVarStyle(['Total Seats', 'Applications', 'Approved', 'Seat Status'])}">
          <caption id="home-dept-caption">Departments and Seat Availability</caption>
          <thead>
            <tr>
              <th scope="col">Department</th>
              <th scope="col">Total Seats</th>
              <th scope="col">Applications</th>
              <th scope="col">Approved</th>
              <th scope="col">Seat Status</th>
            </tr>
          </thead>
          <tbody>
            ${deptRows || '<tr><td colspan="5" class="text-center text-muted py-4">No departments configured yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  return renderLayout({ title: 'Home', activePath: '/', session, flash, content });
}

export function renderRegisterPage({ session, flash, values = {}, error = null }) {
  const errHtml = error ? `<div class="alert alert-danger" role="alert">${escapeHtml(error)}</div>` : '';
  const content = `
    <div class="row justify-content-center">
      <div class="col-md-7 col-lg-5">
        <div class="card shadow-sm border-0">
          <div class="card-body p-4">
            <h1 class="h3 mb-2">Student Registration</h1>
            <p class="text-secondary small mb-4">Create an applicant account to enter your academic results and apply online.</p>
            ${errHtml}
            <form method="POST" action="/register">
              <div class="mb-3">
                <label for="reg-name" class="form-label fw-medium">Full Name</label>
                <span id="reg-name-hint" class="field-hint">Enter your full legal name as on academic transcripts.</span>
                <input type="text" class="form-control" id="reg-name" name="name" required minlength="2" maxlength="120" autocomplete="name" enterkeyhint="next" aria-describedby="reg-name-hint" value="${escapeHtml(values.name || '')}">
                <div class="error-msg">Please enter at least 2 characters for your name.</div>
              </div>

              <div class="mb-3">
                <label for="reg-email" class="form-label fw-medium">Email Address</label>
                <span id="reg-email-hint" class="field-hint">Format: student@example.com</span>
                <input type="email" class="form-control" id="reg-email" name="email" required inputmode="email" autocomplete="username" spellcheck="false" enterkeyhint="next" aria-describedby="reg-email-hint" value="${escapeHtml(values.email || '')}">
                <div class="error-msg">Please enter a valid email address.</div>
              </div>

              <div class="mb-3">
                <label for="reg-phone" class="form-label fw-medium">Phone Number</label>
                <span id="reg-phone-hint" class="field-hint">6–20 digits (e.g., 01711000101)</span>
                <input type="tel" class="form-control" id="reg-phone" name="phone" required inputmode="tel" autocomplete="tel" pattern="[+\\d\\s\\-()]{6,20}" enterkeyhint="next" aria-describedby="reg-phone-hint" value="${escapeHtml(values.phone || '')}">
                <div class="error-msg">Please enter a valid phone number.</div>
              </div>

              <div class="mb-4">
                <div class="d-flex justify-content-between align-items-center">
                  <label for="reg-password" class="form-label fw-medium mb-1">Password</label>
                  <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none" data-toggle-password="reg-password" aria-pressed="false">Show password</button>
                </div>
                <span id="reg-pass-hint" class="field-hint">Minimum 8 characters.</span>
                <input type="password" class="form-control" id="reg-password" name="password" required minlength="8" maxlength="128" autocomplete="new-password" enterkeyhint="done" aria-describedby="reg-pass-hint">
                <div class="error-msg">Password must be at least 8 characters long.</div>
              </div>

              <button type="submit" class="btn btn-primary w-100">Create Student Account</button>
            </form>
            <p class="small text-center mt-3 mb-0">Already registered? <a href="/login">Student Login</a></p>
          </div>
        </div>
      </div>
    </div>
  `;
  return renderLayout({ title: 'Student Registration', activePath: '/register', session, flash, content });
}

export function renderStudentLoginPage({ session, flash, values = {}, error = null }) {
  const errHtml = error ? `<div class="alert alert-danger" role="alert">${escapeHtml(error)}</div>` : '';
  const content = `
    <div class="row justify-content-center">
      <div class="col-md-6 col-lg-5">
        <div class="card shadow-sm border-0">
          <div class="card-body p-4">
            <h1 class="h3 mb-2">Student Login</h1>
            <p class="text-secondary small mb-4">Sign in to manage academic records, submit applications, and track admission status.</p>
            ${errHtml}
            <form method="POST" action="/login">
              <div class="mb-3">
                <label for="login-email" class="form-label fw-medium">Email Address</label>
                <span id="login-email-hint" class="field-hint">Use your registered applicant email.</span>
                <input type="email" class="form-control" id="login-email" name="email" required inputmode="email" autocomplete="username" spellcheck="false" enterkeyhint="next" aria-describedby="login-email-hint" value="${escapeHtml(values.email || '')}">
                <div class="error-msg">Please enter a valid email address.</div>
              </div>

              <div class="mb-4">
                <div class="d-flex justify-content-between align-items-center">
                  <label for="login-password" class="form-label fw-medium mb-1">Password</label>
                  <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none" data-toggle-password="login-password" aria-pressed="false">Show password</button>
                </div>
                <input type="password" class="form-control" id="login-password" name="password" required autocomplete="current-password" enterkeyhint="done">
                <div class="error-msg">Please enter your password.</div>
              </div>

              <button type="submit" class="btn btn-primary w-100">Sign In</button>
            </form>

            <p class="small text-center mt-3 mb-3">New applicant? <a href="/register">Create an account</a></p>

            <details class="small text-secondary border-top pt-3">
              <summary class="fw-medium">Demo student accounts</summary>
              <ul class="mt-2 mb-0 ps-3">
                <li><code>ayesha@example.com</code> / <code>Student@1234</code> (Approved CSE)</li>
                <li><code>tanvir@example.com</code> / <code>Student@1234</code> (Pending CSE)</li>
              </ul>
            </details>
          </div>
        </div>
      </div>
    </div>
  `;
  return renderLayout({ title: 'Student Login', activePath: '/login', session, flash, content });
}

export function renderAdminLoginPage({ session, flash, values = {}, error = null }) {
  const errHtml = error ? `<div class="alert alert-danger" role="alert">${escapeHtml(error)}</div>` : '';
  const content = `
    <div class="row justify-content-center">
      <div class="col-md-6 col-lg-5">
        <div class="card shadow-sm border-0">
          <div class="card-body p-4">
            <h1 class="h3 mb-2">Administrator Login</h1>
            <p class="text-secondary small mb-4">Protected admission management panel for reviewing applications, seats, and merit lists.</p>
            ${errHtml}
            <form method="POST" action="/admin/login">
              <div class="mb-3">
                <label for="admin-username" class="form-label fw-medium">Username</label>
                <input type="text" class="form-control" id="admin-username" name="username" required autocomplete="username" spellcheck="false" autocapitalize="none" enterkeyhint="next" value="${escapeHtml(values.username || '')}">
                <div class="error-msg">Please enter your admin username.</div>
              </div>

              <div class="mb-4">
                <div class="d-flex justify-content-between align-items-center">
                  <label for="admin-password" class="form-label fw-medium mb-1">Password</label>
                  <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none" data-toggle-password="admin-password" aria-pressed="false">Show password</button>
                </div>
                <input type="password" class="form-control" id="admin-password" name="password" required autocomplete="current-password" enterkeyhint="done">
                <div class="error-msg">Please enter your admin password.</div>
              </div>

              <button type="submit" class="btn btn-dark w-100">Sign In as Admin</button>
            </form>

            <details class="small text-secondary border-top pt-3 mt-3">
              <summary class="fw-medium">Demo admin credentials</summary>
              <p class="mt-2 mb-0">Username: <code>admin</code> • Password: <code>Admin@1234</code></p>
            </details>
          </div>
        </div>
      </div>
    </div>
  `;
  return renderLayout({ title: 'Admin Login', activePath: '/admin/login', session, flash, content });
}

export function renderStudentDashboard({ session, flash, student, academicRecord, applications, departments, config, previewResult }) {
  const hasApproved = applications.some((a) => a.status === 'approved');

  const deptOptions = departments
    .map((d) => `<option value="${d.department_id}">${escapeHtml(d.department_name)} (${d.total_seats} seats)</option>`)
    .join('');

  const appRows = applications
    .map((a) => {
      const withdrawControl =
        a.status === 'pending'
          ? `<form method="POST" action="/student/applications/${a.application_id}/withdraw" data-confirm-title="Withdraw Application" data-confirm-message="Withdraw your pending application for ${escapeHtml(a.department_name)}?" data-confirm-action="Withdraw">
               <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
               <button type="submit" class="btn btn-outline-danger btn-sm">Withdraw</button>
             </form>`
          : '<span class="text-muted small">Finalized</span>';

      return `<tr>
        <th scope="row">#${a.application_id}</th>
        <td>${escapeHtml(a.department_name)}</td>
        <td>${escapeHtml(a.admission_cycle)}</td>
        <td>${escapeHtml(a.apply_date)}</td>
        <td>${a.eligibility_status ? statusBadge(a.eligibility_status) : '—'}</td>
        <td>${a.merit_score != null ? Number(a.merit_score).toFixed(2) : '—'}</td>
        <td>${a.merit_position != null ? `#${a.merit_position}` : '—'}</td>
        <td>${statusBadge(a.status)}</td>
        <td>${withdrawControl}</td>
      </tr>`;
    })
    .join('');

  const previewHtml = academicRecord && previewResult
    ? `<div class="alert ${previewResult.eligibility_status === 'eligible' ? 'alert-success' : 'alert-warning'} mt-3 mb-0 small">
         <strong>Current Evaluation (${escapeHtml(config.active_cycle)}):</strong>
         ${previewResult.eligibility_status === 'eligible' ? 'Eligible' : 'Ineligible'}
         • Sample Merit Score: <strong>${previewResult.merit_score.toFixed(2)} / 100</strong>
         (Required: SSC &ge; ${formatGpa(config.min_ssc_gpa)}, HSC &ge; ${formatGpa(config.min_hsc_gpa)}, Combined &ge; ${formatGpa(config.min_total_gpa)})
       </div>`
    : `<div class="alert alert-info mt-3 mb-0 small">
         Save your SSC and HSC GPAs below to check eligibility and unlock online department applications.
       </div>`;

  const content = `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
      <div>
        <h1 class="h3 mb-1">Welcome, ${escapeHtml(student.name)}</h1>
        <p class="text-secondary small mb-0">Applicant ID #${student.student_id} • ${escapeHtml(student.email)} • Active Cycle: ${escapeHtml(config.active_cycle)}</p>
      </div>
      <a href="/merit-list" class="btn btn-outline-primary btn-sm">View Public Merit List</a>
    </div>

    <div class="row g-4 mb-4">
      <div class="col-lg-4">
        <div class="card shadow-sm border-0 h-100">
          <div class="card-body">
            <h2 class="h5 mb-3">Profile Details</h2>
            <form method="POST" action="/student/profile">
              <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
              <div class="mb-3">
                <label for="profile-name" class="form-label small fw-medium">Full Name</label>
                <input type="text" class="form-control" id="profile-name" name="name" required minlength="2" maxlength="120" autocomplete="name" value="${escapeHtml(student.name)}">
              </div>
              <div class="mb-3">
                <label for="profile-phone" class="form-label small fw-medium">Phone</label>
                <input type="tel" class="form-control" id="profile-phone" name="phone" required inputmode="tel" autocomplete="tel" pattern="[+\\d\\s\\-()]{6,20}" value="${escapeHtml(student.phone)}">
              </div>
              <div class="mb-3">
                <label for="profile-email" class="form-label small fw-medium">Email (read-only)</label>
                <input type="email" class="form-control" id="profile-email" value="${escapeHtml(student.email)}" disabled>
              </div>
              <button type="submit" class="btn btn-outline-primary btn-sm">Update Profile</button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-lg-4">
        <div class="card shadow-sm border-0 h-100">
          <div class="card-body">
            <h2 class="h5 mb-3">Academic Information</h2>
            <form method="POST" action="/student/academic">
              <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
              <div class="mb-3">
                <label for="ssc-gpa" class="form-label small fw-medium">SSC / Equivalent GPA</label>
                <span class="field-hint">Scale: 0.00 to 5.00</span>
                <input type="number" step="0.01" min="0" max="5" class="form-control" id="ssc-gpa" name="ssc_gpa" required ${hasApproved ? 'disabled' : ''} value="${academicRecord ? escapeHtml(academicRecord.ssc_gpa) : ''}">
              </div>
              <div class="mb-3">
                <label for="hsc-gpa" class="form-label small fw-medium">HSC / Equivalent GPA</label>
                <span class="field-hint">Scale: 0.00 to 5.00</span>
                <input type="number" step="0.01" min="0" max="5" class="form-control" id="hsc-gpa" name="hsc_gpa" required ${hasApproved ? 'disabled' : ''} value="${academicRecord ? escapeHtml(academicRecord.hsc_gpa) : ''}">
              </div>
              ${hasApproved
                ? '<p class="small text-muted mb-0">Academic records are locked because an application has been approved.</p>'
                : '<button type="submit" class="btn btn-primary btn-sm">Save Academic Record</button>'
              }
            </form>
            ${previewHtml}
          </div>
        </div>
      </div>

      <div class="col-lg-4">
        <div class="card shadow-sm border-0 h-100">
          <div class="card-body">
            <h2 class="h5 mb-3">Submit Online Application</h2>
            <p class="small text-secondary">Select a department for the <strong>${escapeHtml(config.active_cycle)}</strong> admission cycle.</p>
            <form method="POST" action="/student/apply">
              <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
              <div class="mb-3">
                <label for="apply-department" class="form-label small fw-medium">Department Choice</label>
                <select class="form-select" id="apply-department" name="department_id" required ${!academicRecord ? 'disabled' : ''}>
                  <option value="">Choose a department...</option>
                  ${deptOptions}
                </select>
              </div>
              <button type="submit" class="btn btn-success w-100" ${!academicRecord ? 'disabled' : ''}>Submit Application</button>
            </form>
            <p class="small text-muted mt-3 mb-0">You can apply once per department per cycle and withdraw pending applications anytime.</p>
          </div>
        </div>
      </div>
    </div>

    <section>
      <div tabindex="0" role="region" aria-labelledby="student-apps-caption" class="table-wrapper shadow-sm">
        <table class="table table-hover align-middle data-table" style="${colVarStyle(['Department', 'Cycle', 'Applied On', 'Eligibility', 'Merit Score', 'Rank', 'Status', 'Action'])}">
          <caption id="student-apps-caption">My Admission Applications</caption>
          <thead>
            <tr>
              <th scope="col">App ID</th>
              <th scope="col">Department</th>
              <th scope="col">Cycle</th>
              <th scope="col">Applied On</th>
              <th scope="col">Eligibility</th>
              <th scope="col">Merit Score</th>
              <th scope="col">Merit Rank</th>
              <th scope="col">Status</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            ${appRows || '<tr><td colspan="9" class="text-center text-muted py-4">You have not submitted any applications yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  return renderLayout({ title: 'Student Dashboard', activePath: '/student/dashboard', session, flash, content });
}

export function renderMeritListPage({ session, flash, rows, departments, cycles, filters, config }) {
  const deptOptions = departments
    .map((d) => `<option value="${d.department_id}" ${String(filters.departmentId) === String(d.department_id) ? 'selected' : ''}>${escapeHtml(d.department_name)}</option>`)
    .join('');

  const cycleOptions = cycles
    .map((c) => `<option value="${escapeHtml(c)}" ${filters.cycle === c ? 'selected' : ''}>${escapeHtml(c)}</option>`)
    .join('');

  const tableRows = rows
    .map((r) => {
      const seatBadge = r.within_seat_capacity
        ? `<span class="badge bg-primary-subtle text-primary-emphasis">Within ${r.total_seats} Seats</span>`
        : `<span class="badge bg-secondary-subtle text-secondary-emphasis">Waiting List</span>`;
      return `<tr>
        <th scope="row">#${r.merit_position}</th>
        <td>#${r.application_id}</td>
        <td>${escapeHtml(r.student_name)}</td>
        <td>${escapeHtml(r.department_name)}</td>
        <td>${formatGpa(r.ssc_gpa)}</td>
        <td>${formatGpa(r.hsc_gpa)}</td>
        <td class="fw-semibold">${Number(r.merit_score).toFixed(2)}</td>
        <td>${seatBadge}</td>
        <td>${statusBadge(r.status)}</td>
      </tr>`;
    })
    .join('');

  const content = `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <div>
        <h1 class="h3 mb-1">Admission Merit List</h1>
        <p class="text-secondary small mb-0">
          Ranked eligible applicants per department (Criteria: SSC &ge; ${formatGpa(config.min_ssc_gpa)}, HSC &ge; ${formatGpa(config.min_hsc_gpa)}, Total &ge; ${formatGpa(config.min_total_gpa)}).
        </p>
      </div>
    </div>

    <search class="card shadow-sm border-0 mb-4">
      <div class="card-body">
        <form method="GET" action="/merit-list" class="row g-3 align-items-end">
          <div class="col-md-5">
            <label for="merit-dept" class="form-label small fw-medium">Department</label>
            <select id="merit-dept" name="department_id" class="form-select">
              <option value="">All Departments</option>
              ${deptOptions}
            </select>
          </div>
          <div class="col-md-4">
            <label for="merit-cycle" class="form-label small fw-medium">Admission Cycle</label>
            <select id="merit-cycle" name="cycle" class="form-select">
              <option value="">All Cycles</option>
              ${cycleOptions}
            </select>
          </div>
          <div class="col-md-3 d-flex gap-2">
            <button type="submit" class="btn btn-primary flex-grow-1">Filter</button>
            <a href="/merit-list" class="btn btn-outline-secondary">Reset</a>
          </div>
        </form>
      </div>
    </search>

    <section>
      <div tabindex="0" role="region" aria-labelledby="merit-table-caption" class="table-wrapper shadow-sm">
        <table class="table table-hover align-middle data-table" style="${colVarStyle(['App ID', 'Applicant', 'Department', 'SSC GPA', 'HSC GPA', 'Merit Score', 'Seat Status', 'Decision'])}">
          <caption id="merit-table-caption">Ranked Eligible Applicants (${rows.length})</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">App ID</th>
              <th scope="col">Applicant Name</th>
              <th scope="col">Department</th>
              <th scope="col">SSC GPA</th>
              <th scope="col">HSC GPA</th>
              <th scope="col">Merit Score</th>
              <th scope="col">Seat Status</th>
              <th scope="col">Decision</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows || '<tr><td colspan="9" class="text-center text-muted py-4">No eligible ranked applications match your filters.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  return renderLayout({ title: 'Merit List', activePath: '/merit-list', session, flash, content });
}

export function renderAdminDashboard({ session, flash, applications, departments, cycles, filters, config, report }) {
  const deptOptions = departments
    .map((d) => `<option value="${d.department_id}" ${String(filters.departmentId) === String(d.department_id) ? 'selected' : ''}>${escapeHtml(d.department_name)}</option>`)
    .join('');

  const cycleOptions = cycles
    .map((c) => `<option value="${escapeHtml(c)}" ${filters.cycle === c ? 'selected' : ''}>${escapeHtml(c)}</option>`)
    .join('');

  const appRows = applications
    .map((a) => {
      return `<tr>
        <th scope="row">#${a.application_id}</th>
        <td>
          <div class="fw-semibold">${escapeHtml(a.student_name)}</div>
          <div class="small text-muted">${escapeHtml(a.student_email)} • ${escapeHtml(a.student_phone)}</div>
        </td>
        <td>
          <div>${escapeHtml(a.department_name)}</div>
          <div class="small text-muted">${escapeHtml(a.admission_cycle)}</div>
        </td>
        <td>${formatGpa(a.ssc_gpa)} / ${formatGpa(a.hsc_gpa)}</td>
        <td>
          ${a.eligibility_status ? statusBadge(a.eligibility_status) : '—'}
          <div class="small text-muted mt-1">Score: ${a.merit_score != null ? Number(a.merit_score).toFixed(2) : '—'} ${a.merit_position != null ? `(Rank #${a.merit_position})` : ''}</div>
        </td>
        <td>${statusBadge(a.status)}</td>
        <td>
          <div class="d-flex flex-wrap gap-1 align-items-center">
            <form method="POST" action="/admin/applications/${a.application_id}/status" class="d-flex gap-1">
              <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
              <select name="status" aria-label="Status for application ${a.application_id}" class="form-select form-select-sm">
                <option value="pending" ${a.status === 'pending' ? 'selected' : ''}>Pending</option>
                <option value="approved" ${a.status === 'approved' ? 'selected' : ''}>Approve</option>
                <option value="rejected" ${a.status === 'rejected' ? 'selected' : ''}>Reject</option>
              </select>
              <button type="submit" class="btn btn-outline-primary btn-sm">Save</button>
            </form>
            <form method="POST" action="/admin/applications/${a.application_id}/delete" data-confirm-title="Delete Application" data-confirm-message="Permanently delete application #${a.application_id} (${escapeHtml(a.student_name)})?" data-confirm-action="Delete">
              <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
              <button type="submit" class="btn btn-outline-danger btn-sm">Delete</button>
            </form>
          </div>
        </td>
      </tr>`;
    })
    .join('');

  const content = `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
      <div>
        <h1 class="h3 mb-1">Admin Application Management</h1>
        <p class="text-secondary small mb-0">Review applicant records, evaluate eligibility, update admission statuses, and generate merit rankings.</p>
      </div>
      <form method="POST" action="/admin/recalculate">
        <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
        <button type="submit" class="btn btn-success">Recalculate &amp; Generate Merit List</button>
      </form>
    </div>

    <div class="row g-3 mb-4">
      <div class="col-6 col-lg-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Total Applications</div><div class="stat-value">${report.total_applications}</div></div>
      </div>
      <div class="col-6 col-lg-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Pending Review</div><div class="stat-value text-warning-emphasis">${report.pending_count}</div></div>
      </div>
      <div class="col-6 col-lg-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Approved</div><div class="stat-value text-success">${report.approved_count}</div></div>
      </div>
      <div class="col-6 col-lg-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Rejected</div><div class="stat-value text-danger">${report.rejected_count}</div></div>
      </div>
    </div>

    <search class="card shadow-sm border-0 mb-4">
      <div class="card-body">
        <form method="GET" action="/admin/dashboard" class="row g-2 align-items-end">
          <div class="col-md-3">
            <label for="admin-search-q" class="form-label small fw-medium">Search Student or App ID</label>
            <input type="search" id="admin-search-q" name="q" class="form-control" placeholder="Name, email, or ID" value="${escapeHtml(filters.query || '')}">
          </div>
          <div class="col-md-3">
            <label for="admin-filter-dept" class="form-label small fw-medium">Department</label>
            <select id="admin-filter-dept" name="department_id" class="form-select">
              <option value="">All Departments</option>
              ${deptOptions}
            </select>
          </div>
          <div class="col-6 col-md-2">
            <label for="admin-filter-cycle" class="form-label small fw-medium">Cycle</label>
            <select id="admin-filter-cycle" name="cycle" class="form-select">
              <option value="">All Cycles</option>
              ${cycleOptions}
            </select>
          </div>
          <div class="col-6 col-md-2">
            <label for="admin-filter-status" class="form-label small fw-medium">Status</label>
            <select id="admin-filter-status" name="status" class="form-select">
              <option value="">All</option>
              <option value="pending" ${filters.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="approved" ${filters.status === 'approved' ? 'selected' : ''}>Approved</option>
              <option value="rejected" ${filters.status === 'rejected' ? 'selected' : ''}>Rejected</option>
            </select>
          </div>
          <div class="col-6 col-md-2">
            <label for="admin-filter-elig" class="form-label small fw-medium">Eligibility</label>
            <select id="admin-filter-elig" name="eligibility" class="form-select">
              <option value="">All</option>
              <option value="eligible" ${filters.eligibility === 'eligible' ? 'selected' : ''}>Eligible</option>
              <option value="ineligible" ${filters.eligibility === 'ineligible' ? 'selected' : ''}>Ineligible</option>
            </select>
          </div>
          <div class="col-12 d-flex gap-2 justify-content-end pt-1">
            <button type="submit" class="btn btn-primary btn-sm px-3">Search</button>
            <a href="/admin/dashboard" class="btn btn-outline-secondary btn-sm px-3">Reset</a>
          </div>
        </form>
      </div>
    </search>

    <section class="mb-4">
      <div tabindex="0" role="region" aria-labelledby="admin-apps-caption" class="table-wrapper shadow-sm">
        <table class="table table-hover align-middle data-table" style="${colVarStyle(['Applicant', 'Department & Cycle', 'SSC / HSC', 'Eligibility & Merit', 'Status', 'Manage'])}">
          <caption id="admin-apps-caption">Submitted Applications (${applications.length})</caption>
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Applicant</th>
              <th scope="col">Department &amp; Cycle</th>
              <th scope="col">SSC / HSC</th>
              <th scope="col">Eligibility &amp; Merit</th>
              <th scope="col">Status</th>
              <th scope="col">Manage</th>
            </tr>
          </thead>
          <tbody>
            ${appRows || '<tr><td colspan="7" class="text-center text-muted py-4">No applications match your search criteria.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card shadow-sm border-0">
      <div class="card-body">
        <h2 class="h5 mb-2">Configurable Eligibility Criteria &amp; Merit Weights</h2>
        <p class="small text-secondary mb-3">Updating criteria automatically re-evaluates eligibility and regenerates merit rankings.</p>
        <form method="POST" action="/admin/config" class="row g-3">
          <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
          <div class="col-md-4">
            <label for="cfg-cycle" class="form-label small fw-medium">Active Admission Cycle</label>
            <input type="text" class="form-control" id="cfg-cycle" name="active_cycle" required maxlength="60" value="${escapeHtml(config.active_cycle)}">
          </div>
          <div class="col-6 col-md-2">
            <label for="cfg-min-ssc" class="form-label small fw-medium">Min SSC GPA</label>
            <input type="number" step="0.01" min="0" max="5" class="form-control" id="cfg-min-ssc" name="min_ssc_gpa" required value="${escapeHtml(config.min_ssc_gpa)}">
          </div>
          <div class="col-6 col-md-2">
            <label for="cfg-min-hsc" class="form-label small fw-medium">Min HSC GPA</label>
            <input type="number" step="0.01" min="0" max="5" class="form-control" id="cfg-min-hsc" name="min_hsc_gpa" required value="${escapeHtml(config.min_hsc_gpa)}">
          </div>
          <div class="col-6 col-md-2">
            <label for="cfg-min-total" class="form-label small fw-medium">Min Combined</label>
            <input type="number" step="0.01" min="0" max="10" class="form-control" id="cfg-min-total" name="min_total_gpa" required value="${escapeHtml(config.min_total_gpa)}">
          </div>
          <div class="col-6 col-md-1">
            <label for="cfg-w-ssc" class="form-label small fw-medium">SSC Wt</label>
            <input type="number" step="1" min="0" class="form-control" id="cfg-w-ssc" name="ssc_weight" required value="${escapeHtml(config.ssc_weight)}">
          </div>
          <div class="col-6 col-md-1">
            <label for="cfg-w-hsc" class="form-label small fw-medium">HSC Wt</label>
            <input type="number" step="1" min="0" class="form-control" id="cfg-w-hsc" name="hsc_weight" required value="${escapeHtml(config.hsc_weight)}">
          </div>
          <div class="col-12">
            <button type="submit" class="btn btn-primary btn-sm">Save Criteria &amp; Recalculate</button>
          </div>
        </form>
      </div>
    </section>
  `;

  return renderLayout({ title: 'Admin Dashboard', activePath: '/admin/dashboard', session, flash, content });
}

export function renderAdminDepartmentsPage({ session, flash, departments }) {
  const rows = departments
    .map((d) => {
      const remaining = Math.max(0, d.total_seats - d.approved_count);
      return `<tr>
        <th scope="row">#${d.department_id}</th>
        <td>
          <form method="POST" action="/admin/departments/${d.department_id}/update" class="row g-2 align-items-center">
            <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
            <div class="col-sm-7">
              <label class="visually-hidden" for="dept-name-${d.department_id}">Department Name</label>
              <input type="text" class="form-control form-control-sm" id="dept-name-${d.department_id}" name="department_name" required maxlength="100" value="${escapeHtml(d.department_name)}">
            </div>
            <div class="col-sm-3">
              <label class="visually-hidden" for="dept-seats-${d.department_id}">Total Seats</label>
              <input type="number" class="form-control form-control-sm" id="dept-seats-${d.department_id}" name="total_seats" required min="1" max="10000" value="${d.total_seats}">
            </div>
            <div class="col-sm-2">
              <button type="submit" class="btn btn-outline-primary btn-sm w-100">Update</button>
            </div>
          </form>
        </td>
        <td>${d.application_count}</td>
        <td>${d.approved_count}</td>
        <td>${remaining}</td>
        <td>
          <form method="POST" action="/admin/departments/${d.department_id}/delete" data-confirm-title="Delete Department" data-confirm-message="Delete ${escapeHtml(d.department_name)}? Departments with existing applications cannot be deleted." data-confirm-action="Delete">
            <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
            <button type="submit" class="btn btn-outline-danger btn-sm">Delete</button>
          </form>
        </td>
      </tr>`;
    })
    .join('');

  const content = `
    <div class="mb-4">
      <h1 class="h3 mb-1">Department &amp; Seat Management</h1>
      <p class="text-secondary small mb-0">Add new academic departments, update seat capacities, or remove unused departments.</p>
    </div>

    <section class="card shadow-sm border-0 mb-4">
      <div class="card-body">
        <h2 class="h5 mb-3">Add Department</h2>
        <form method="POST" action="/admin/departments" class="row g-3 align-items-end">
          <input type="hidden" name="_csrf" value="${escapeHtml(session.csrf)}">
          <div class="col-md-6">
            <label for="new-dept-name" class="form-label small fw-medium">Department Name</label>
            <input type="text" class="form-control" id="new-dept-name" name="department_name" required minlength="2" maxlength="100" placeholder="e.g., Software Engineering (SWE)">
          </div>
          <div class="col-md-3">
            <label for="new-dept-seats" class="form-label small fw-medium">Total Seats</label>
            <input type="number" class="form-control" id="new-dept-seats" name="total_seats" required min="1" max="10000" value="40">
          </div>
          <div class="col-md-3">
            <button type="submit" class="btn btn-primary w-100">Create Department</button>
          </div>
        </form>
      </div>
    </section>

    <section>
      <div tabindex="0" role="region" aria-labelledby="dept-mgmt-caption" class="table-wrapper shadow-sm">
        <table class="table table-hover align-middle data-table" style="${colVarStyle(['Name & Seat Capacity', 'Applications', 'Approved', 'Remaining', 'Delete'])}">
          <caption id="dept-mgmt-caption">Departments (${departments.length})</caption>
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Department Name &amp; Total Seats</th>
              <th scope="col">Applications</th>
              <th scope="col">Approved</th>
              <th scope="col">Remaining</th>
              <th scope="col">Delete</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="6" class="text-center text-muted py-4">No departments found.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  return renderLayout({ title: 'Departments & Seats', activePath: '/admin/departments', session, flash, content });
}

export function renderAdminReportsPage({ session, flash, overall, departmentRows, cycles, selectedCycle }) {
  const cycleOptions = cycles
    .map((c) => `<option value="${escapeHtml(c)}" ${selectedCycle === c ? 'selected' : ''}>${escapeHtml(c)}</option>`)
    .join('');

  const deptReportRows = departmentRows
    .map((r) => `<tr>
      <th scope="row">${escapeHtml(r.department_name)}</th>
      <td>${r.total_seats}</td>
      <td>${r.total_applications}</td>
      <td>${r.pending_count}</td>
      <td>${r.approved_count}</td>
      <td>${r.rejected_count}</td>
      <td>${r.eligible_count}</td>
      <td>${r.ineligible_count}</td>
      <td class="fw-semibold">${r.remaining_seats}</td>
    </tr>`)
    .join('');

  const content = `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
      <div>
        <h1 class="h3 mb-1">Admission SQL Reports</h1>
        <p class="text-secondary small mb-0">Department-wise application counts, status totals, eligibility breakdown, and seat occupancy.</p>
      </div>
      <form method="GET" action="/admin/reports" class="d-flex gap-2 align-items-center">
        <label for="report-cycle" class="small fw-medium">Cycle:</label>
        <select id="report-cycle" name="cycle" class="form-select form-select-sm">
          <option value="">All Cycles</option>
          ${cycleOptions}
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Apply</button>
      </form>
    </div>

    <div class="row g-3 mb-4">
      <div class="col-6 col-md-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Registered Students</div><div class="stat-value">${overall.total_students}</div></div>
      </div>
      <div class="col-6 col-md-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Pending</div><div class="stat-value text-warning-emphasis">${overall.pending_count}</div></div>
      </div>
      <div class="col-6 col-md-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Approved</div><div class="stat-value text-success">${overall.approved_count}</div></div>
      </div>
      <div class="col-6 col-md-3">
        <div class="stat-card p-3 shadow-sm"><div class="small text-secondary">Rejected</div><div class="stat-value text-danger">${overall.rejected_count}</div></div>
      </div>
    </div>

    <section class="mb-4">
      <div tabindex="0" role="region" aria-labelledby="reports-dept-caption" class="table-wrapper shadow-sm">
        <table class="table table-hover align-middle data-table" style="${colVarStyle(['Total Seats', 'Applications', 'Pending', 'Approved', 'Rejected', 'Eligible', 'Ineligible', 'Remaining Seats'])}">
          <caption id="reports-dept-caption">Department-Wise Application Summary</caption>
          <thead>
            <tr>
              <th scope="col">Department</th>
              <th scope="col">Total Seats</th>
              <th scope="col">Applications</th>
              <th scope="col">Pending</th>
              <th scope="col">Approved</th>
              <th scope="col">Rejected</th>
              <th scope="col">Eligible</th>
              <th scope="col">Ineligible</th>
              <th scope="col">Remaining Seats</th>
            </tr>
          </thead>
          <tbody>
            ${deptReportRows || '<tr><td colspan="9" class="text-center text-muted py-4">No department data available.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>

    <details class="card shadow-sm border-0">
      <summary class="card-body fw-semibold">Database Schema &amp; SQL Aggregation Query Reference</summary>
      <div class="card-body border-top pt-3 small">
        <p class="mb-2"><strong>Relational Tables (PK / FK):</strong> <code>Students(student_id)</code>, <code>Departments(department_id)</code>, <code>Academic_Records(record_id, FK student_id)</code>, <code>Applications(application_id, FK student_id, FK department_id)</code>, <code>Admission_Results(result_id, FK application_id)</code>, <code>Admins(admin_id)</code>, <code>Admission_Config(config_id)</code>.</p>
        <pre tabindex="0" class="bg-light p-3 rounded border mb-0"><code>SELECT d.department_name, d.total_seats,
  COUNT(a.application_id) AS total_applications,
  SUM(CASE WHEN a.status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
  SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END) AS approved_count,
  SUM(CASE WHEN a.status = 'rejected' THEN 1 ELSE 0 END) AS rejected_count
FROM Departments d
LEFT JOIN Applications a ON a.department_id = d.department_id
GROUP BY d.department_id, d.department_name, d.total_seats;</code></pre>
      </div>
    </details>
  `;

  return renderLayout({ title: 'Admin Reports', activePath: '/admin/reports', session, flash, content });
}
