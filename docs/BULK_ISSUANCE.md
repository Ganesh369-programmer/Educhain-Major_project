# BULK_ISSUANCE.md

> Read AGENTS.md first. This file is the source of truth for the **Bulk Certificate Issuance** feature.
> If this file conflicts with the project rules in AGENTS.md, the rules in AGENTS.md win. Report the conflict, do not guess.

---

## 1. Goal (in plain words)

An approved institution uploads:
1. A **certificate template** (an image of their certificate design), and
2. An **Excel sheet** (one row per student).

The platform then creates **one certificate per row**: it writes the student's name, roll number etc. on the template, adds a **QR code**, saves the file, and records the certificate hash on the blockchain.

Scanning the QR opens the public verification page and shows VALID / REVOKED.

Example: a college has 300 students. Today they issue 300 times by hand. With this feature they upload 1 template + 1 Excel and click "Issue".

---

## 2. Non-negotiable rules (from AGENTS.md, repeated because they matter here)

- Only **admin-approved issuers** can bulk issue. Check in Django AND the smart contract enforces it.
- Blockchain stores only: hash, issuer address, timestamps, status. **No student name, roll number, email on-chain.**
- A credential's DB status becomes ACTIVE **only after the on-chain transaction is confirmed**.
- Signing uses the institution's **platform-custodied, Fernet-encrypted wallet**. Never accept a private key in any request.
- Issuance must go through the real API, never Django admin edits.
- Revocation stays one-way. Bulk issuance must not add any "un-revoke".
- Certificate QR contains **only a verification URL** (no personal data).

---

## 3. User flow (step by step)

1. Institution opens **Bulk Issue** page.
2. **Step 1 - Template.** Upload a PNG/JPG. (Max 5 MB, min 1200 px wide.)
3. **Step 2 - Place fields.** Drag boxes on the template: Name, Roll No, Course, Grade, Date, QR code. Positions are saved as **percentages** (0-100) of width/height, so they work at any image size.
4. **Step 3 - Excel.** Upload `.xlsx`. The system validates it and shows errors per row.
5. **Step 4 - Preview.** Show the first 3 generated certificates. Institution must tick "I checked the preview".
6. **Step 5 - Confirm.** A background job starts. Page shows a progress bar (e.g. 120/300).
7. **Step 6 - Report.** Show success count, failed rows with reasons, and a "Download all as ZIP" button.

---

## 4. Excel format

Required columns (exact header names, case-insensitive):

| Column | Example | Notes |
|---|---|---|
| student_email | ravi@gmail.com | Used to link or claim the credential |
| student_name | Ravi Patil | Printed on certificate (stays off-chain) |
| roll_no | 241042001 | Printed on certificate |
| course | B.E. Computer Engineering | |
| grade | A+ | |
| issue_date | 2026-06-30 | Format YYYY-MM-DD |

Optional: any extra columns (e.g. `cgpa`, `batch`). The institution can map extra columns to template fields in Step 2.

Validation rules (reject the row, not the whole file, unless the header is wrong):
- Missing required value.
- Invalid email format.
- Bad date.
- Duplicate row (same email + course + issue_date) inside the file.
- Duplicate of an already-issued, non-revoked credential for the same student + course + date.
- Max **500 rows** per upload (configurable).
- File must be `.xlsx`, max 2 MB. Reject macros / other types. Read with `openpyxl` in read-only mode, never evaluate formulas.

---

## 5. Students who have no account yet ("claim" flow)

Many students will not be registered. Decision: **issue by email, student claims later.**

- Credential gets `student = NULL`, `student_email = <email>`, `claim_status = UNCLAIMED`.
- The hash on-chain is computed from the certificate file, so it does not depend on whether the student has an account.
- When a student registers (or logs in) with a **verified** matching email, run the claim: set `student = user`, `claim_status = CLAIMED`.
- Unclaimed credentials are still **verifiable** by QR/ID. They just do not appear in any student dashboard or public profile until claimed.
- Never auto-claim on an unverified email. If email verification does not exist yet, claim requires the student to enter a code sent to that email (see Open Questions).

---

## 6. How one certificate is produced (pipeline)

For each valid row:

1. Generate `credential_id` (UUID) **before** drawing, so the QR can contain it.
2. QR content = `{FRONTEND_BASE_URL}/verify/{credential_id}`. Nothing else.
3. Draw template + text + QR using Pillow. Output a **PDF** (and a PNG preview).
4. Compute `SHA-256` of the final PDF bytes. This is the credential hash.
5. Store the file via the mock IPFS service (get CID).
6. Add `(credential_id, hash, cid, metadata_hash)` to the current **chunk**.
7. After 50 rows (or end of file), call `batchIssueCredentials` in **one transaction** signed with the institution's custodial wallet.
8. After the transaction receipt says success, mark those rows ACTIVE in DB. If the transaction fails, mark them FAILED with a reason. Do not leave them PENDING.

Why chunks of ~50: one giant transaction can run out of gas. Small chunks keep each tx safe, and one bad chunk does not ruin the whole job.

Important: **the hash must be taken from the final file.** If anything changes the file after hashing, verification by upload will fail.

---

## 7. Database changes

New models (names are suggestions, keep consistent with DATABASE_SCHEMA.md):

- `CertificateTemplate`: institution (FK), name, image_file, width_px, height_px, created_at.
- `TemplateField`: template (FK), field_type (NAME, ROLL_NO, COURSE, GRADE, DATE, QR, CUSTOM), column_name (for CUSTOM), x_pct, y_pct, w_pct, h_pct, font_size_pct, font_color, alignment.
- `BulkIssuanceJob`: institution (FK), template (FK), uploaded_by (FK), status (QUEUED, RUNNING, COMPLETED, COMPLETED_WITH_ERRORS, FAILED), total_rows, success_count, failed_count, created_at, finished_at.
- `BulkIssuanceRow`: job (FK), row_number, status (PENDING, ISSUED, FAILED), error_message, credential (FK nullable).

Changes to `Credential`:
- `student` becomes nullable.
- add `student_email` (indexed) and `claim_status` (UNCLAIMED / CLAIMED).
- add `bulk_job` (FK nullable) so we can trace which job created it.

Rules: do **not** store the uploaded Excel long-term. Delete it after processing (it contains personal data). Keep only the per-row result.

---

## 8. API endpoints (add to API_SPECIFICATION.md)

All require JWT and role = approved institution (admin cannot bulk issue on behalf of a college).

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/templates/` | Upload template image |
| GET | `/api/templates/` | List my templates |
| PUT | `/api/templates/{id}/fields/` | Save field positions |
| POST | `/api/bulk-issuance/validate/` | Upload Excel, return row errors (no issuing) |
| POST | `/api/bulk-issuance/preview/` | Return first 3 rendered previews |
| POST | `/api/bulk-issuance/jobs/` | Start job (needs `preview_confirmed: true`) |
| GET | `/api/bulk-issuance/jobs/{id}/` | Progress + counts |
| GET | `/api/bulk-issuance/jobs/{id}/rows/` | Per-row results |
| GET | `/api/bulk-issuance/jobs/{id}/download/` | ZIP of certificates |

Error codes to reuse: `ISSUER_NOT_ONCHAIN_APPROVED` (409), `VALIDATION_ERROR` (400), `FORBIDDEN` (403).

---

## 9. Background job

- Use a simple, beginner-friendly approach. Option A (recommended for a college project): a **management-command worker or a thread started by the view**, with job state saved in the DB. Option B: Celery + Redis (more setup, not required).
- Job must be **resumable/safe**: if it stops half-way, already ISSUED rows are not re-issued (check row status).
- One running job per institution at a time.

---

## 10. Security checklist

- Template upload: verify it is really an image (Pillow `verify()`), strip EXIF, limit size and pixel count (avoid decompression bombs).
- Excel: no formula evaluation, size/row limits, ignore unknown sheets.
- Escape text before drawing (no template injection). Truncate overly long names to fit the box.
- File names are generated by the server (UUID), never taken from user input.
- Only the owning institution can read its templates, jobs, rows and ZIPs.
- Rate limit job creation.
- Log who started each job (audit trail).
- Never log student emails in plain server logs in bulk.

---

## 11. Tests (write NEGATIVE tests first)

Negative:
1. Non-institution user calls any endpoint -> 403.
2. Institution with status PENDING/REJECTED/SUSPENDED -> 403.
3. Approved in DB but NOT whitelisted on-chain -> 409 `ISSUER_NOT_ONCHAIN_APPROVED`, no rows created.
4. Wrong file type / over size / over 500 rows -> 400.
5. Wrong headers -> 400 with list of missing columns.
6. Row with bad email/date -> that row FAILED, others continue.
7. Start job without `preview_confirmed` -> 400.
8. Institution A reads Institution B's job/template -> 404.
9. Chain transaction fails -> rows FAILED, none ACTIVE, no "stuck PENDING".
10. Request body contains a private key field -> ignored/rejected, never used.

Happy path:
11. 3-row Excel -> 3 ACTIVE credentials, each `verifyCredential` returns exists, QR URL opens verification.
12. 120 rows -> 3 chunks (50 + 50 + 20), all ACTIVE.
13. Unclaimed credential becomes CLAIMED after student signs up with matching verified email.
14. Re-uploading the same sheet does not create duplicates.

---

## 12. Build phases (one phase per agent prompt)

- **B1 - Template upload + field editor (backend + frontend).** Models, upload endpoint, save percentages, React drag-and-drop editor. No chain work.
- **B2 - Excel validation + preview rendering.** Parse, validate, render 3 previews with Pillow. Still no chain.
- **B3 - Credential model changes + claim flow.** Nullable student, email, claim on signup. Migration + tests.
- **B4 - Bulk issuance job.** Chunked `batchIssueCredentials`, job + row models, progress endpoint. **Use Antigravity (blockchain-critical).**
- **B5 - Frontend wizard + progress + report + ZIP.** Build only, no dev server.
- **B6 - Hardening.** Limits, audit log, cleanup of uploaded Excel, full test run.

---

## 13. Out of scope (do NOT build now)

- Email sending to students (future).
- Multiple pages / multiple templates per job.
- Digital signature images upload by faculty.
- Revoking a whole batch in one click (future; must still be one-way).
- Editing a certificate after issuance (not allowed; revoke and re-issue).
