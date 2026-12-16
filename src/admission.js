export function evaluateAcademicRecord(academicRecord, config) {
  const ssc = Number(academicRecord.ssc_gpa);
  const hsc = Number(academicRecord.hsc_gpa);
  const totalGpa = Number((ssc + hsc).toFixed(2));
  const totalWeight = Number(config.ssc_weight) + Number(config.hsc_weight);

  const rawScore =
    ((ssc / 5.0) * Number(config.ssc_weight) + (hsc / 5.0) * Number(config.hsc_weight)) *
    (100.0 / totalWeight);
  const meritScore = Number(rawScore.toFixed(2));

  const isEligible =
    ssc >= Number(config.min_ssc_gpa) &&
    hsc >= Number(config.min_hsc_gpa) &&
    totalGpa >= Number(config.min_total_gpa);

  return {
    merit_score: meritScore,
    eligibility_status: isEligible ? 'eligible' : 'ineligible',
  };
}

export function getAdmissionConfig(db) {
  return db.prepare('SELECT * FROM Admission_Config WHERE config_id = 1').get();
}

export function updateAdmissionConfig(db, input) {
  const activeCycle = String(input.active_cycle ?? '').trim();
  const minSsc = Number(input.min_ssc_gpa);
  const minHsc = Number(input.min_hsc_gpa);
  const minTotal = Number(input.min_total_gpa);
  const sscWeight = Number(input.ssc_weight);
  const hscWeight = Number(input.hsc_weight);

  if (!activeCycle || activeCycle.length > 60) {
    throw new Error('Active admission cycle is required (max 60 characters).');
  }
  if (!Number.isFinite(minSsc) || minSsc < 0 || minSsc > 5) {
    throw new Error('Minimum SSC GPA must be between 0.00 and 5.00.');
  }
  if (!Number.isFinite(minHsc) || minHsc < 0 || minHsc > 5) {
    throw new Error('Minimum HSC GPA must be between 0.00 and 5.00.');
  }
  if (!Number.isFinite(minTotal) || minTotal < 0 || minTotal > 10) {
    throw new Error('Minimum combined GPA must be between 0.00 and 10.00.');
  }
  if (!Number.isFinite(sscWeight) || sscWeight < 0 || !Number.isFinite(hscWeight) || hscWeight < 0 || sscWeight + hscWeight <= 0) {
    throw new Error('SSC and HSC weights must be non-negative and sum to more than 0.');
  }

  db.prepare(`
    UPDATE Admission_Config
    SET active_cycle = ?,
        min_ssc_gpa = ?,
        min_hsc_gpa = ?,
        min_total_gpa = ?,
        ssc_weight = ?,
        hsc_weight = ?,
        updated_at = datetime('now')
    WHERE config_id = 1
  `).run(activeCycle, round2(minSsc), round2(minHsc), round2(minTotal), round2(sscWeight), round2(hscWeight));

  return recalculateAllResults(db);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function recalculateAllResults(db) {
  return withTransaction(db, () => {
    const config = getAdmissionConfig(db);
    if (!config) {
      throw new Error('Admission configuration missing.');
    }

    const rows = db.prepare(`
      SELECT
        a.application_id,
        a.department_id,
        a.admission_cycle,
        a.apply_date,
        ar.ssc_gpa,
        ar.hsc_gpa
      FROM Applications a
      LEFT JOIN Academic_Records ar ON ar.student_id = a.student_id
    `).all();

    const evaluated = rows.map((row) => {
      if (row.ssc_gpa == null || row.hsc_gpa == null) {
        return {
          ...row,
          ssc_gpa: 0,
          hsc_gpa: 0,
          merit_score: 0,
          eligibility_status: 'ineligible',
        };
      }
      const res = evaluateAcademicRecord(row, config);
      return { ...row, ...res };
    });

    // Partition eligible applicants per (department_id, admission_cycle) for merit ranking
    const groups = new Map();
    for (const item of evaluated) {
      if (item.eligibility_status !== 'eligible') continue;
      const key = `${item.department_id}::${item.admission_cycle}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }

    const positions = new Map();
    for (const items of groups.values()) {
      // Deterministic tie-breaking: merit_score DESC -> hsc_gpa DESC -> ssc_gpa DESC -> apply_date ASC -> application_id ASC
      items.sort((a, b) => {
        if (b.merit_score !== a.merit_score) return b.merit_score - a.merit_score;
        if (b.hsc_gpa !== a.hsc_gpa) return b.hsc_gpa - a.hsc_gpa;
        if (b.ssc_gpa !== a.ssc_gpa) return b.ssc_gpa - a.ssc_gpa;
        if (a.apply_date !== b.apply_date) return a.apply_date < b.apply_date ? -1 : 1;
        return a.application_id - b.application_id;
      });
      items.forEach((item, index) => {
        positions.set(item.application_id, index + 1);
      });
    }

    const upsert = db.prepare(`
      INSERT INTO Admission_Results (application_id, merit_score, merit_position, eligibility_status, evaluated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(application_id) DO UPDATE SET
        merit_score = excluded.merit_score,
        merit_position = excluded.merit_position,
        eligibility_status = excluded.eligibility_status,
        evaluated_at = datetime('now')
    `);

    for (const item of evaluated) {
      const pos = positions.get(item.application_id) ?? null;
      upsert.run(item.application_id, item.merit_score, pos, item.eligibility_status);
    }

    return {
      total_evaluated: evaluated.length,
      eligible_count: positions.size,
      ineligible_count: evaluated.length - positions.size,
    };
  });
}

export function getOverallReport(db, cycle = null) {
  const activeCycle = cycle && cycle.trim() ? cycle.trim() : null;
  const studentRow = db.prepare('SELECT COUNT(*) AS total_students FROM Students').get();
  const deptRow = db.prepare('SELECT COUNT(*) AS total_departments, COALESCE(SUM(total_seats), 0) AS total_seats FROM Departments').get();
  const appRow = db.prepare(`
    SELECT
      COUNT(a.application_id) AS total_applications,
      COALESCE(SUM(CASE WHEN a.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
      COALESCE(SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END), 0) AS approved_count,
      COALESCE(SUM(CASE WHEN a.status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected_count,
      COALESCE(SUM(CASE WHEN r.eligibility_status = 'eligible' THEN 1 ELSE 0 END), 0) AS eligible_count,
      COALESCE(SUM(CASE WHEN r.eligibility_status = 'ineligible' THEN 1 ELSE 0 END), 0) AS ineligible_count
    FROM Applications a
    LEFT JOIN Admission_Results r ON r.application_id = a.application_id
    WHERE (? IS NULL OR a.admission_cycle = ?)
  `).get(activeCycle, activeCycle);

  return {
    ...studentRow,
    ...deptRow,
    ...appRow,
  };
}

export function getDepartmentReport(db, cycle = null) {
  const activeCycle = cycle && cycle.trim() ? cycle.trim() : null;
  return db.prepare(`
    SELECT
      d.department_id,
      d.department_name,
      d.total_seats,
      COUNT(a.application_id) AS total_applications,
      COALESCE(SUM(CASE WHEN a.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
      COALESCE(SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END), 0) AS approved_count,
      COALESCE(SUM(CASE WHEN a.status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected_count,
      COALESCE(SUM(CASE WHEN r.eligibility_status = 'eligible' THEN 1 ELSE 0 END), 0) AS eligible_count,
      COALESCE(SUM(CASE WHEN r.eligibility_status = 'ineligible' THEN 1 ELSE 0 END), 0) AS ineligible_count,
      (d.total_seats - COALESCE(SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END), 0)) AS remaining_seats
    FROM Departments d
    LEFT JOIN Applications a ON a.department_id = d.department_id AND (? IS NULL OR a.admission_cycle = ?)
    LEFT JOIN Admission_Results r ON r.application_id = a.application_id
    GROUP BY d.department_id, d.department_name, d.total_seats
    ORDER BY d.department_name ASC
  `).all(activeCycle, activeCycle);
}

export function getMeritList(db, { departmentId = null, cycle = null } = {}) {
  const deptId = departmentId ? Number(departmentId) : null;
  const activeCycle = cycle && cycle.trim() ? cycle.trim() : null;
  return db.prepare(`
    SELECT
      a.application_id,
      a.admission_cycle,
      a.apply_date,
      a.status,
      s.student_id,
      s.name AS student_name,
      d.department_id,
      d.department_name,
      d.total_seats,
      ar.ssc_gpa,
      ar.hsc_gpa,
      r.merit_score,
      r.merit_position,
      r.eligibility_status,
      CASE WHEN r.merit_position <= d.total_seats THEN 1 ELSE 0 END AS within_seat_capacity
    FROM Admission_Results r
    INNER JOIN Applications a ON a.application_id = r.application_id
    INNER JOIN Students s ON s.student_id = a.student_id
    INNER JOIN Departments d ON d.department_id = a.department_id
    INNER JOIN Academic_Records ar ON ar.student_id = s.student_id
    WHERE r.eligibility_status = 'eligible'
      AND (? IS NULL OR d.department_id = ?)
      AND (? IS NULL OR a.admission_cycle = ?)
    ORDER BY d.department_name ASC, r.merit_position ASC
  `).all(deptId, deptId, activeCycle, activeCycle);
}

export function searchApplications(db, { query = '', departmentId = null, status = '', eligibility = '', cycle = null } = {}) {
  const trimmed = query.trim();
  const likePattern = trimmed ? `%${trimmed}%` : null;
  const deptId = departmentId ? Number(departmentId) : null;
  const statusFilter = ['pending', 'approved', 'rejected'].includes(status) ? status : null;
  const eligFilter = ['eligible', 'ineligible'].includes(eligibility) ? eligibility : null;
  const activeCycle = cycle && cycle.trim() ? cycle.trim() : null;

  return db.prepare(`
    SELECT
      a.application_id,
      a.student_id,
      a.department_id,
      a.admission_cycle,
      a.apply_date,
      a.status,
      s.name AS student_name,
      s.email AS student_email,
      s.phone AS student_phone,
      d.department_name,
      d.total_seats,
      ar.ssc_gpa,
      ar.hsc_gpa,
      r.merit_score,
      r.merit_position,
      r.eligibility_status
    FROM Applications a
    INNER JOIN Students s ON s.student_id = a.student_id
    INNER JOIN Departments d ON d.department_id = a.department_id
    LEFT JOIN Academic_Records ar ON ar.student_id = s.student_id
    LEFT JOIN Admission_Results r ON r.application_id = a.application_id
    WHERE (? IS NULL OR s.name LIKE ? OR s.email LIKE ? OR CAST(a.application_id AS TEXT) = ?)
      AND (? IS NULL OR a.department_id = ?)
      AND (? IS NULL OR a.status = ?)
      AND (? IS NULL OR r.eligibility_status = ?)
      AND (? IS NULL OR a.admission_cycle = ?)
    ORDER BY a.apply_date DESC, a.application_id DESC
  `).all(
    likePattern,
    likePattern,
    likePattern,
    trimmed,
    deptId,
    deptId,
    statusFilter,
    statusFilter,
    eligFilter,
    eligFilter,
    activeCycle,
    activeCycle
  );
}
