# Feature Roadmap

Each phase lists objective, features, and work by layer. Phases are meant to be built roughly in order, since later phases depend on earlier ones (e.g., you cannot issue a credential before an issuer can be whitelisted).

## Phase 1 — Project Setup
- **Objective:** working skeleton for all three layers.
- **Backend:** Django project + apps scaffolded, DRF installed, SQLite configured, `.env` handling.
- **Frontend:** React app (Vite), Tailwind configured, routing skeleton, Axios client.
- **Blockchain:** Hardhat project initialized, local network running.
- **Testing:** CI/local scripts can run `manage.py check`, `npm run build`, `npx hardhat compile` successfully.

## Phase 2 — Authentication and Users
- **Objective:** register/login for all roles.
- **Backend:** `accounts` app — `User` model, JWT endpoints, role-based permission classes.
- **Frontend:** login/register pages, `AuthContext`, protected route wrapper.
- **Testing:** auth flow tests (register, login, refresh, role-based 403s).

## Phase 3 — Institution Onboarding
- **Objective:** institutions can register and upload KYC documents.
- **Backend:** `institutions` app — `Institution` model, registration endpoint, file upload handling.
- **Frontend:** institution registration form (multi-step: basic info → documents → wallet connect).
- **Database:** `Institution` table live.

## Phase 4 — Admin Institution Approval
- **Objective:** admin can review and approve/reject institutions.
- **Backend:** approve/reject endpoints, notification on decision.
- **Frontend:** Admin dashboard — pending applications queue, document preview, approve/reject actions.
- **Dependencies:** Phase 3.

## Phase 5 — Issuer Authorization (On-Chain Whitelist)
- **Objective:** approval actually grants on-chain issuance rights.
- **Blockchain:** deploy `CredentialPlatform` contract (issuer + credential registry) to local/testnet.
- **Backend:** `blockchain` app wrapper (`approve_issuer()`), wired into the institution-approval flow.
- **Testing:** Hardhat tests for `approveIssuer`/`onlyApprovedIssuer`; backend test that approval triggers the correct on-chain call (mocked).

## Phase 6 — Credential Database
- **Objective:** off-chain credential model ready before on-chain issuance is wired up.
- **Backend:** `credentials` app — `Credential`, `CredentialShare` models, serializers.
- **Database:** migrations for `Credential`-related tables.

## Phase 7 — Smart Contract (Credential Registry)
- **Objective:** issuance/revocation functions complete and tested.
- **Blockchain:** `issueCredential`, `batchIssueCredentials`, `revokeCredential`, `verifyCredential` implemented and unit-tested (see `BLOCKCHAIN_SPECIFICATION.md`).

## Phase 8 — Blockchain Credential Issuance
- **Objective:** end-to-end issuance (single credential) works.
- **Backend:** document hashing, IPFS upload, `blockchain.issue_credential()` call, `Credential` row lifecycle (PENDING → ACTIVE).
- **Frontend:** issuer "Issue Credential" form.
- **Testing:** integration test against local Hardhat node.

## Phase 9 — Credential Verification
- **Objective:** public verification works end-to-end.
- **Backend:** `verification` app — public endpoint, hash comparison, `VerificationRecord` logging.
- **Frontend:** public verification page (enter ID or scan QR), result display (VALID/REVOKED/INVALID/NOT_FOUND).

## Phase 10 — Credential Revocation
- **Objective:** issuers/admin can revoke, and verification reflects it.
- **Backend:** revoke endpoint, on-chain call, status update.
- **Frontend:** "Revoke" action in issuer dashboard with reason field.

## Phase 11 — Student Credential Dashboard
- **Objective:** students can see and manage their own credentials.
- **Frontend:** student dashboard listing credentials with status badges.
- **Backend:** `/student/credentials/` endpoint.

## Phase 12 — Credential Sharing and QR Verification
- **Objective:** selective sharing works end-to-end.
- **Backend:** `CredentialShare` creation endpoint, scoped public verification response.
- **Frontend:** "Generate Share Link/QR" UI, QR code rendering.

## Phase 13 — Recruiter / Career Platform
- **Objective:** recruiters can verify and view public career profiles.
- **Backend:** `recruiters` app, public profile endpoint respecting `public_profile_enabled`.
- **Frontend:** recruiter dashboard, public profile page.

## Phase 14 - Admin portal (do this first)
Approve/reject institutions and companies from a React admin page. Show on-chain whitelist badge. Make status fields read-only in Django admin.
Agent: Trae or Antigravity (touches approval flow, so review carefully).

## Phase 15 - Bulk certificate issuance (see docs/BULK_ISSUANCE.md)
Why before social: it makes real certificates exist in bulk and adds claimed/unclaimed credentials that the social feature needs.

| Step | Work | Agent |
|---|---|---|
| B1 | Template upload + drag-and-drop field editor | Trae |
| B2 | Excel validation + preview of first 3 certificates | Trae |
| B3 | Unclaimed credentials + claim on signup | Antigravity |
| B4 | Chunked bulk issuance job (batchIssueCredentials) | Antigravity |
| B5 | Frontend wizard, progress, report, ZIP | Trae (build only) |
| B6 | Hardening, limits, cleanup, full tests | Trae |

## Phase 16 - Social network (see docs/SOCIAL_NETWORK.md)

| Step | Work | Agent |
|---|---|---|
| S1 | Backend: posts, images, public feed | Trae |
| S2 | Likes, comments, reports, rate limits, moderation | Trae |
| S3 | Share verified credential card (live status) | Antigravity |
| S4 | Frontend Feed page + composer | Trae (build only) |
| S5 | Social profile + "Share to feed" button | Trae (build only) |
| S6 | Explore page using Drift Gallery | Trae (build only) |
| S7 | Admin reports tab + hardening | Trae |

Order: 14 -> 15 (B1..B6) -> 16 (S1..S7). S3 needs B3 first.

## Future versions (not in this project)
Video posts, job postings, notifications, direct messages, email delivery of certificates, batch revocation, SIWE wallet ownership proof.

## Dependency Summary

```
Phase 1 → 2 → 3 → 4 → 5 → (6,7 can run in parallel) → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15
```
Phases 6 and 7 (credential DB model, smart contract functions) have no dependency on each other and can be built in parallel once Phase 5 (whitelist) is done.
