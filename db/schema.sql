PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS Students (
  student_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT NOT NULL UNIQUE CHECK (length(trim(email)) > 0),
  phone TEXT NOT NULL CHECK (length(trim(phone)) > 0),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Departments (
  department_id INTEGER PRIMARY KEY AUTOINCREMENT,
  department_name TEXT NOT NULL UNIQUE CHECK (length(trim(department_name)) > 0),
  total_seats INTEGER NOT NULL CHECK (total_seats > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Academic_Records (
  record_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL UNIQUE,
  ssc_gpa REAL NOT NULL CHECK (ssc_gpa >= 0.0 AND ssc_gpa <= 5.0),
  hsc_gpa REAL NOT NULL CHECK (hsc_gpa >= 0.0 AND hsc_gpa <= 5.0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (student_id) REFERENCES Students(student_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Applications (
  application_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  department_id INTEGER NOT NULL,
  admission_cycle TEXT NOT NULL CHECK (length(trim(admission_cycle)) > 0),
  apply_date TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  FOREIGN KEY (student_id) REFERENCES Students(student_id) ON DELETE CASCADE,
  FOREIGN KEY (department_id) REFERENCES Departments(department_id) ON DELETE RESTRICT,
  UNIQUE (student_id, department_id, admission_cycle)
);

CREATE TABLE IF NOT EXISTS Admission_Results (
  result_id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL UNIQUE,
  merit_score REAL NOT NULL CHECK (merit_score >= 0.0),
  merit_position INTEGER CHECK (merit_position IS NULL OR merit_position > 0),
  eligibility_status TEXT NOT NULL CHECK (eligibility_status IN ('eligible', 'ineligible')),
  evaluated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (application_id) REFERENCES Applications(application_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Admins (
  admin_id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE CHECK (length(trim(username)) > 0),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Admission_Config (
  config_id INTEGER PRIMARY KEY CHECK (config_id = 1),
  active_cycle TEXT NOT NULL CHECK (length(trim(active_cycle)) > 0),
  min_ssc_gpa REAL NOT NULL CHECK (min_ssc_gpa >= 0.0 AND min_ssc_gpa <= 5.0),
  min_hsc_gpa REAL NOT NULL CHECK (min_hsc_gpa >= 0.0 AND min_hsc_gpa <= 5.0),
  min_total_gpa REAL NOT NULL CHECK (min_total_gpa >= 0.0 AND min_total_gpa <= 10.0),
  ssc_weight REAL NOT NULL CHECK (ssc_weight >= 0.0),
  hsc_weight REAL NOT NULL CHECK (hsc_weight >= 0.0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((ssc_weight + hsc_weight) > 0.0)
);

CREATE INDEX IF NOT EXISTS idx_applications_dept_status ON Applications(department_id, status);
CREATE INDEX IF NOT EXISTS idx_applications_student ON Applications(student_id);
CREATE INDEX IF NOT EXISTS idx_results_eligibility_score ON Admission_Results(eligibility_status, merit_score DESC);
