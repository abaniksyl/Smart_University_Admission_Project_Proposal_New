# Smart University Admission Management System

Web-based DBMS prototype for the **CSE 224 Database Management System** proposal ([Smart_University_Admission_Project_Proposal_Updated(1).pdf](Smart_University_Admission_Project_Proposal_Updated(1).pdf)), built with **Node.js (v24 built-in `node:sqlite` + `node:http`)**, **HTML/CSS**, and **Bootstrap 5**.

## Features Implemented

- **Student Module**
  - Student registration and login (`scrypt` salted password hashing + signed `HttpOnly` session cookies)
  - Profile management (`name`, `phone`)
  - Academic record submission & updates (`ssc_gpa`, `hsc_gpa`, locked after application approval)
  - Online department application submission for the active cycle, status tracking (`pending`, `approved`, `rejected`), and pending application withdrawal
- **Admission Management Module**
  - Configurable academic eligibility rules (`min_ssc_gpa`, `min_hsc_gpa`, `min_total_gpa`) and merit score weights (`ssc_weight`, `hsc_weight`)
  - Automated per-department merit list generation with deterministic tie-breaking:
    1. Highest Merit Score: `((SSC / 5) * ssc_weight + (HSC / 5) * hsc_weight) * (100 / (ssc_weight + hsc_weight))`
    2. Higher HSC GPA
    3. Higher SSC GPA
    4. Earlier Application Timestamp (`apply_date`, then `application_id`)
  - Department and seat capacity management (CRUD + capacity enforcement on approval)
- **Admin Module**
  - Protected administrator panel (`/admin/login`, `/admin/dashboard`, `/admin/departments`, `/admin/reports`)
  - Search & multi-criteria filtering (`q`, department, cycle, status, eligibility)
  - Status updates, record deletion with confirmation dialogs, and SQL aggregation reports

## Database Schema

Defined in `db/schema.sql` using primary keys, foreign keys, `UNIQUE` constraints, and `CHECK` constraints:

- `Students` (`student_id`, `name`, `email`, `phone`, `password_hash`, `created_at`)
- `Departments` (`department_id`, `department_name`, `total_seats`, `created_at`)
- `Academic_Records` (`record_id`, `student_id`, `ssc_gpa`, `hsc_gpa`, `updated_at`)
- `Applications` (`application_id`, `student_id`, `department_id`, `admission_cycle`, `apply_date`, `status`)
- `Admission_Results` (`result_id`, `application_id`, `merit_score`, `merit_position`, `eligibility_status`, `evaluated_at`)
- `Admins` (`admin_id`, `username`, `password_hash`, `created_at`)
- `Admission_Config` (`config_id`, `active_cycle`, `min_ssc_gpa`, `min_hsc_gpa`, `min_total_gpa`, `ssc_weight`, `hsc_weight`, `updated_at`)

## Run Locally

```bash
npm start
```

Then open: `http://127.0.0.1:3000`

### Demo Credentials (Seeded Automatically on First Run)

- **Admin**: username `admin`, password `Admin@1234` (`/admin/login`)
- **Students**: `ayesha@example.com` or `tanvir@example.com`, password `Student@1234` (`/login`)

## Run Automated Tests

```bash
npm test
```
