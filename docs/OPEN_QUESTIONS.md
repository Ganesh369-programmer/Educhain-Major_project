# Open Questions

Decisions that were ambiguous in the original requirements and were resolved with a reasonable default for the prototype. Revisit these before treating the project as production-ready, and update this file whenever one is resolved differently.

## 1. Historical vs. Current Issuer Whitelist Check at Verification Time

**Question:** If a credential was issued while an institution was whitelisted, but the institution is later revoked (e.g., found fraudulent), should old credentials from that issuer immediately show as untrustworthy, or keep their original valid status with a separate "issuer since revoked" warning?

**Default used:** Verification checks *current* whitelist status. If the issuer has since been revoked, verification result includes an explicit warning ("issuer's authorization has since been revoked") alongside whatever the credential's own status is, rather than silently marking every past credential REVOKED. This matches the fraud-prevention discussion earlier — revocation of an issuer should flag their past output, not necessarily erase it, since some of those credentials may have been legitimately issued before the fraud began.

## 2. Refresh Token Storage Strategy

**Question:** httpOnly cookie (more secure, more backend setup) vs. in-memory storage (simpler, but lost on tab close) for the refresh token.

**Default used:** In-memory storage documented as an accepted trade-off for the academic prototype's timeline (see `AUTHENTICATION.md`). Revisit if the project moves toward a real deployment.

## 3. Trust Tier Assignment Automation

**Question:** Should trust tier (1/2/3) be fully automated from the registration_type/documents, or always require a manual admin decision even for obvious cases (e.g., a UGC-listed university)?

**Default used:** Automated pre-check suggests a tier based on `institution_type` and document format validation, but the Admin always makes the final tier decision at approval time (not fully automatic) — keeps a human in the loop for the prototype.

## 4. Credential ID Generation

**Question:** Should `credentialId` (the on-chain bytes32 key) be a hash of student+institution+credential-type+date, a random UUID converted to bytes32, or something else?

**Default used:** A deterministic hash (e.g., keccak256 of `student_id + institution_id + credential_type + issue_date + a random nonce`) so IDs are unpredictable (nonce) but reproducible for debugging given the inputs. Finalize the exact formula when implementing Phase 7/8.

## 5. Batch Issuance Partial Failure Handling

**Question:** If 3 out of 500 rows in a bulk CSV upload fail (bad data, duplicate hash), should the whole batch transaction fail, or should valid rows still be issued and failures reported separately?

**Default used:** Per `API_SPECIFICATION.md`'s `/credentials/issue-batch/status/` design, valid rows are issued and failures are reported individually — avoids one bad row blocking an entire graduating class's issuance. Confirm this matches the actual demo/report expectations before building Phase 8.

## 6. Admin Credential Revocation Override — Reason Requirement

**Question:** Should Admin-initiated revocation (overriding a normal issuer) require a mandatory, recorded reason, distinct from an issuer's own revocation reason?

**Default used:** Yes — mandatory reason field, logged distinctly, since this is a higher-trust override action (see `SECURITY.md` audit logging).

## 7. Public Career Profile — Profile-Level Toggle vs. Per-Credential Visibility

**Question:** When a student enables their public career profile (`public_profile_enabled=True`), should all `ACTIVE` credentials automatically appear on the public profile, or should the student be able to pick individually which credentials are visible to recruiters (while keeping others hidden unless shared via a `CredentialShare` link)?

**Default used:** Profile-level toggle only for Phase 13 (`StudentProfile.public_profile_enabled`, default `False`). When enabled, all `ACTIVE` credentials are visible (excluding `REVOKED`, `PENDING`, and all PII). Revisit if students need granular per-credential public visibility controls.

## 8. Recruiter Candidate Search Scope

**Question:** Should `GET /api/v1/recruiter/candidates/?q=` match only credential `title` and `institution_name`, or should it also search student `full_name` or `credential_type`?

**Default used:** Matches `credential.title` and `institution.name` only (across `ACTIVE` credentials on profiles with `public_profile_enabled=True`), keeping search focused on verified skills and institutions rather than name lookup.



## Q: Email verification for claiming credentials
Claiming an unclaimed credential needs proof the student owns the email. Options: (a) send a 6-digit code by email (needs SMTP, can use console backend for demo), (b) trust the email typed at signup (weak, demo only).
Current decision: use (a) with Django console email backend (`EMAIL_BACKEND` env var, defaulting to `console.EmailBackend`) for the demo; 6-digit codes are stored as keyed SHA-256 hashes, compared in constant time, expire in 10 minutes, lock after 5 wrong attempts, and enforce a 60s cooldown / 5-per-hour send limit. Option (b) is NOT allowed.

## Q: Follow feature - DECIDED
Simple one-way follow is in the MVP. Feed has "Following" and "Everyone" tabs.

## Q: How is the Drift Gallery built? - ANSWERED
Plain React + CSS 3D + requestAnimationFrame (no Three.js). Reviewed from the zip. Integration plan is in docs/DRIFT_GALLERY_INTEGRATION.md.

## Q: SWAYAM-NPTEL stuck approval - SOLVED
Cause was a status edited outside the approve API. Rule stays: approve only through the real API.

## Q: Background job approach for bulk issuance
Recommended: thread/management-command worker with DB job state (simple). Celery only if the viva needs scalability talk.

## Q: Max rows and chunk size
Defaults: 500 rows per upload, 50 per blockchain transaction. Test gas on Ganache and adjust.

## Q: Should REVOKED credentials stay visible in old posts?
Current decision: yes, card changes to REVOKED (shows honesty of the system). Cannot be newly shared once revoked.

