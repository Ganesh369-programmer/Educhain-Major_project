"""
Phase B3 Tests — Unclaimed Credentials + Email Verification + Claim Flow.
Negative tests come first (a–l), followed by happy-path tests (m–r).
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import io
import re
import uuid
from unittest.mock import patch

from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, close_old_connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone
from openpyxl import Workbook
from rest_framework import status
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import EmailVerificationCode, User, UserRole
from apps.bulk_issuance.excel_service import parse_and_validate_excel
from apps.bulk_issuance.models import CertificateTemplate, TemplateField, TemplateFieldType
from apps.credentials.claim_service import create_unclaimed_credential
from apps.credentials.models import ClaimStatus, Credential, CredentialStatus
from apps.credentials.services import compute_document_hash, compute_ipfs_cid
from apps.institutions.models import Institution, InstitutionStatus, InstitutionType, IssuerProfile
from apps.recruiters.models import RecruiterProfile
from apps.students.models import StudentProfile


def _auth_header(user):
    token = RefreshToken.for_user(user).access_token
    return f"Bearer {token}"


def _extract_code_from_outbox():
    assert mail.outbox, "Expected an email in django.core.mail.outbox"
    body = mail.outbox[-1].body
    match = re.search(r"\b(\d{6})\b", body)
    assert match, f"Could not find 6-digit code in email body: {body}"
    return match.group(1)


def _make_approved_institution(suffix="1"):
    inst = Institution.objects.create(
        name=f"B3 University {suffix}",
        institution_type=InstitutionType.UNIVERSITY,
        official_website=f"https://b3-{suffix}.edu",
        official_email_domain=f"b3-{suffix}.edu",
        registration_number=f"REG-B3-{suffix}-{uuid.uuid4().hex[:6]}",
        wallet_address=f"0x{uuid.uuid4().hex[:40]}",
        status=InstitutionStatus.APPROVED,
        trust_tier=1,
    )
    return inst


def _make_xlsx_bytes(rows):
    wb = Workbook()
    ws = wb.active
    ws.append(["student_email", "student_name", "roll_no", "course", "grade", "issue_date"])
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


class PhaseB3NegativeTests(APITestCase):
    def setUp(self):
        self.institution = _make_approved_institution("neg")
        self.issuer_user = User.objects.create_user(
            email="issuer_b3@b3-neg.edu",
            password="Password123!",
            role=UserRole.ISSUER,
            email_verified=True,
        )
        IssuerProfile.objects.create(user=self.issuer_user, institution=self.institution)

        self.recruiter_user = User.objects.create_user(
            email="recruiter_b3@company.com",
            password="Password123!",
            role=UserRole.RECRUITER,
            email_verified=True,
        )
        RecruiterProfile.objects.create(user=self.recruiter_user, company_name="Acme Corp")

        self.admin_user = User.objects.create_superuser(
            email="admin_b3@educhain.local",
            password="Password123!",
            email_verified=True,
        )

        self.student_user = User.objects.create_user(
            email="student_a@educhain.local",
            password="Password123!",
            role=UserRole.STUDENT,
            email_verified=False,
        )
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user,
            full_name="Student A",
            public_profile_enabled=True,
        )

    def test_a_anonymous_returns_401(self):
        for method, url in (
            ("post", "/api/auth/email/send-code/"),
            ("post", "/api/auth/email/verify/"),
            ("post", "/api/credentials/claim/"),
            ("get", "/api/credentials/claimable-count/"),
        ):
            resp = getattr(self.client, method)(url, {}, format="json")
            self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED, url)

    def test_b_non_student_roles_return_403_on_claim_and_count(self):
        for user in (self.issuer_user, self.recruiter_user, self.admin_user):
            self.client.credentials(HTTP_AUTHORIZATION=_auth_header(user))
            r_claim = self.client.post("/api/credentials/claim/", {}, format="json")
            r_count = self.client.get("/api/credentials/claimable-count/")
            self.assertEqual(r_claim.status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(r_count.status_code, status.HTTP_403_FORBIDDEN)

    def test_c_unverified_student_gets_403_on_claim_and_count(self):
        create_unclaimed_credential(
            institution=self.institution,
            student_email=self.student_user.email,
            credential_type="Certificate",
            title="Unclaimed Cert",
            issue_date=date(2026, 6, 1),
            document_hash=compute_document_hash(b"b3-unverified-1"),
            ipfs_cid=compute_ipfs_cid(b"b3-unverified-1"),
        )
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))

        r_claim = self.client.post("/api/credentials/claim/", {}, format="json")
        r_count = self.client.get("/api/credentials/claimable-count/")
        self.assertEqual(r_claim.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(r_count.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            Credential.objects.filter(claim_status=ClaimStatus.UNCLAIMED).count(),
            1,
        )

    def test_d_wrong_code_and_5_attempts_lock(self):
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))
        mail.outbox.clear()
        self.client.post("/api/auth/email/send-code/", {}, format="json")
        real_code = _extract_code_from_outbox()
        wrong_code = "000000" if real_code != "000000" else "999999"

        for i in range(4):
            resp = self.client.post("/api/auth/email/verify/", {"code": wrong_code}, format="json")
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertEqual(resp.data.get("code"), "INVALID_CODE")

        # 5th wrong attempt locks the code
        resp5 = self.client.post("/api/auth/email/verify/", {"code": wrong_code}, format="json")
        self.assertEqual(resp5.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(resp5.data.get("code"), "CODE_LOCKED")

        # Even the real code is now rejected
        resp_real = self.client.post("/api/auth/email/verify/", {"code": real_code}, format="json")
        self.assertEqual(resp_real.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(resp_real.data.get("code"), "CODE_LOCKED")

    def test_e_expired_and_reused_code_rejected(self):
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))
        mail.outbox.clear()
        self.client.post("/api/auth/email/send-code/", {}, format="json")
        code = _extract_code_from_outbox()

        record = EmailVerificationCode.objects.get(user=self.student_user)
        record.expires_at = timezone.now() - timedelta(minutes=1)
        record.save(update_fields=["expires_at"])

        resp_exp = self.client.post("/api/auth/email/verify/", {"code": code}, format="json")
        self.assertEqual(resp_exp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(resp_exp.data.get("code"), "CODE_EXPIRED")

        # Reset expiry, verify once, then try reusing the same code
        record.expires_at = timezone.now() + timedelta(minutes=5)
        record.save(update_fields=["expires_at"])
        resp_ok = self.client.post("/api/auth/email/verify/", {"code": code}, format="json")
        self.assertEqual(resp_ok.status_code, status.HTTP_200_OK)

        resp_reuse = self.client.post("/api/auth/email/verify/", {"code": code}, format="json")
        self.assertEqual(resp_reuse.status_code, status.HTTP_400_BAD_REQUEST)

    def test_f_resend_cooldown_60s_and_hourly_limit_5(self):
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))
        r1 = self.client.post("/api/auth/email/send-code/", {}, format="json")
        self.assertEqual(r1.status_code, status.HTTP_200_OK)

        # Immediate resend within 60s -> 429
        r2 = self.client.post("/api/auth/email/send-code/", {}, format="json")
        self.assertEqual(r2.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

        # Backdate existing codes to bypass 60s cooldown, up to 5 codes in last hour
        for _ in range(4):
            EmailVerificationCode.objects.filter(user=self.student_user).update(
                created_at=timezone.now() - timedelta(seconds=120)
            )
            r = self.client.post("/api/auth/email/send-code/", {}, format="json")
            self.assertEqual(r.status_code, status.HTTP_200_OK)

        # 6th code in the same hour (even after 60s cooldown) -> 429
        EmailVerificationCode.objects.filter(user=self.student_user).update(
            created_at=timezone.now() - timedelta(seconds=120)
        )
        r6 = self.client.post("/api/auth/email/send-code/", {}, format="json")
        self.assertEqual(r6.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_g_code_never_in_response_or_logs_and_is_hashed_in_db(self):
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))
        mail.outbox.clear()
        with self.assertLogs("apps.accounts.views", level="INFO") as cm:
            resp = self.client.post("/api/auth/email/send-code/", {}, format="json")

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        raw_code = _extract_code_from_outbox()

        self.assertNotIn(raw_code, str(resp.data))
        joined_logs = "\n".join(cm.output)
        self.assertNotIn(raw_code, joined_logs)
        self.assertNotIn(self.student_user.email, joined_logs)

        record = EmailVerificationCode.objects.get(user=self.student_user)
        self.assertNotEqual(record.code_hash, raw_code)
        self.assertEqual(len(record.code_hash), 64)
        self.assertTrue(record.matches_code(raw_code))

    def test_h_student_a_cannot_claim_b_and_case_insensitive_match_works(self):
        # Credential for Student B
        create_unclaimed_credential(
            institution=self.institution,
            student_email="student_b@educhain.local",
            credential_type="Degree",
            title="B.Tech",
            issue_date=date(2026, 5, 10),
            document_hash=compute_document_hash(b"b3-student-b"),
            ipfs_cid=compute_ipfs_cid(b"b3-student-b"),
        )
        # Credential for Student A with mixed-case email
        cred_a = create_unclaimed_credential(
            institution=self.institution,
            student_email="Student_A@EduChain.Local",
            credential_type="Certificate",
            title="Python",
            issue_date=date(2026, 5, 11),
            document_hash=compute_document_hash(b"b3-student-a"),
            ipfs_cid=compute_ipfs_cid(b"b3-student-a"),
        )

        self.student_user.email_verified = True
        self.student_user.save(update_fields=["email_verified"])
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))

        resp = self.client.post("/api/credentials/claim/", {}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["claimed_count"], 1)

        cred_a.refresh_from_db()
        self.assertEqual(cred_a.claim_status, ClaimStatus.CLAIMED)
        self.assertEqual(cred_a.student_id, self.student_profile.id)
        self.assertEqual(
            Credential.objects.filter(student_email="student_b@educhain.local", claim_status=ClaimStatus.UNCLAIMED).count(),
            1,
        )

    def test_j_db_constraint_rejects_invalid_states(self):
        # 1. CLAIMED with no student
        with self.assertRaises(IntegrityError), transaction.atomic():
            Credential.objects.create(
                student=None,
                student_email="x@y.com",
                claim_status=ClaimStatus.CLAIMED,
                institution=self.institution,
                credential_type="Certificate",
                title="Bad 1",
                issue_date=date(2026, 1, 1),
                document_hash=compute_document_hash(b"bad-1"),
                ipfs_cid=compute_ipfs_cid(b"bad-1"),
            )

        # 2. UNCLAIMED with a student
        with self.assertRaises(IntegrityError), transaction.atomic():
            Credential.objects.create(
                student=self.student_profile,
                student_email="student_a@educhain.local",
                claim_status=ClaimStatus.UNCLAIMED,
                institution=self.institution,
                credential_type="Certificate",
                title="Bad 2",
                issue_date=date(2026, 1, 1),
                document_hash=compute_document_hash(b"bad-2"),
                ipfs_cid=compute_ipfs_cid(b"bad-2"),
            )

        # 3. UNCLAIMED with empty email
        with self.assertRaises(IntegrityError), transaction.atomic():
            Credential.objects.create(
                student=None,
                student_email="",
                claim_status=ClaimStatus.UNCLAIMED,
                institution=self.institution,
                credential_type="Certificate",
                title="Bad 3",
                issue_date=date(2026, 1, 1),
                document_hash=compute_document_hash(b"bad-3"),
                ipfs_cid=compute_ipfs_cid(b"bad-3"),
            )

    def test_k_unclaimed_hidden_everywhere_and_public_verify_has_no_pii(self):
        unclaimed = create_unclaimed_credential(
            institution=self.institution,
            student_email=self.student_user.email,
            credential_type="Certificate",
            title="Secret Unclaimed Cert",
            issue_date=date(2026, 5, 1),
            document_hash=compute_document_hash(b"b3-hidden-unclaimed"),
            ipfs_cid=compute_ipfs_cid(b"b3-hidden-unclaimed"),
            status=CredentialStatus.ACTIVE,
            tx_hash="0x" + "11" * 32,
        )

        # 1. Student dashboard & /credentials/
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.student_user))
        self.assertEqual(self.client.get("/api/v1/student/credentials/").data["results"] if isinstance(self.client.get("/api/v1/student/credentials/").data, dict) else self.client.get("/api/v1/student/credentials/").data, [])
        cred_list = self.client.get("/api/v1/credentials/").data
        items = cred_list["results"] if isinstance(cred_list, dict) else cred_list
        self.assertEqual(items, [])

        # 2. Student detail & verification history -> 403/empty, never 500
        self.assertEqual(self.client.get(f"/api/v1/credentials/{unclaimed.id}/").status_code, status.HTTP_403_FORBIDDEN)
        hist_resp = self.client.get(f"/api/v1/verify/history/{unclaimed.id}/")
        self.assertEqual(hist_resp.status_code, status.HTTP_200_OK)
        hist_items = hist_resp.data["results"] if isinstance(hist_resp.data, dict) else hist_resp.data
        self.assertEqual(hist_items, [])

        # 3. Share creation -> 403 (never 500)
        share_resp = self.client.post(f"/api/v1/student/credentials/{unclaimed.id}/share/", {}, format="json")
        self.assertIn(share_resp.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

        # 4. Public student profile
        pub_prof = self.client.get(f"/api/v1/student/profile/public/{self.student_profile.id}/")
        self.assertEqual(pub_prof.status_code, status.HTTP_200_OK)
        self.assertEqual(pub_prof.data["credentials"], [])

        # 5. Recruiter search
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(self.recruiter_user))
        rec_resp = self.client.get("/api/v1/recruiter/candidates/?q=Secret")
        self.assertEqual(rec_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(rec_resp.data["results"], [])

        # 6. Public verify has no student_email or student_name
        self.client.credentials()
        with patch("apps.verification.views.BlockchainService.verify_credential", return_value={"exists": True, "revoked": False}):
            ver_resp = self.client.get(f"/api/v1/verify/{unclaimed.id}/")
        self.assertEqual(ver_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(ver_resp.data["result"], "VALID")
        self.assertNotIn("student_email", ver_resp.data)
        self.assertNotIn("student_name", ver_resp.data)
        self.assertNotIn(self.student_user.email, str(ver_resp.data))

    def test_l_changing_email_resets_email_verified(self):
        self.student_user.email_verified = True
        self.student_user.save(update_fields=["email_verified"])
        self.student_user.refresh_from_db()
        self.assertTrue(self.student_user.email_verified)

        self.student_user.email = "new_address@educhain.local"
        self.student_user.save(update_fields=["email"])
        self.student_user.refresh_from_db()
        self.assertFalse(self.student_user.email_verified)


class PhaseB3ParallelClaimTests(TransactionTestCase):
    def test_i_two_parallel_claims_claim_each_credential_exactly_once(self):
        inst = _make_approved_institution("parallel")
        user = User.objects.create_user(
            email="parallel_student@educhain.local",
            password="Password123!",
            role=UserRole.STUDENT,
            email_verified=True,
        )
        StudentProfile.objects.create(user=user, full_name="Parallel Student")

        for i in range(3):
            create_unclaimed_credential(
                institution=inst,
                student_email=user.email,
                credential_type="Certificate",
                title=f"Parallel Cert {i}",
                issue_date=date(2026, 6, 1),
                document_hash=compute_document_hash(f"parallel-{i}".encode()),
                ipfs_cid=compute_ipfs_cid(f"parallel-{i}".encode()),
            )

        token = str(RefreshToken.for_user(user).access_token)

        def _do_claim():
            close_old_connections()
            c = APIClient()
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
            resp = c.post("/api/credentials/claim/", {}, format="json")
            close_old_connections()
            return resp.status_code, resp.data.get("claimed_count")

        with ThreadPoolExecutor(max_workers=2) as pool:
            res1, res2 = list(pool.map(lambda _: _do_claim(), range(2)))

        self.assertEqual(res1[0], status.HTTP_200_OK)
        self.assertEqual(res2[0], status.HTTP_200_OK)
        self.assertEqual(res1[1] + res2[1], 3)
        self.assertEqual(
            Credential.objects.filter(student__user=user, claim_status=ClaimStatus.CLAIMED).count(),
            3,
        )


class PhaseB3HappyPathTests(APITestCase):
    def setUp(self):
        self.institution = _make_approved_institution("happy")
        self.issuer_user = User.objects.create_user(
            email="issuer_happy@b3-happy.edu",
            password="Password123!",
            role=UserRole.ISSUER,
            email_verified=True,
        )
        IssuerProfile.objects.create(user=self.issuer_user, institution=self.institution)

    def test_m_n_o_p_q_r_full_claim_lifecycle_and_b2_duplicate_check(self):
        target_email = "freshstudent@educhain.local"

        c1 = create_unclaimed_credential(
            institution=self.institution,
            student_email=target_email,
            credential_type="Degree",
            title="B.E. Computer Science",
            issue_date=date(2026, 6, 15),
            document_hash=compute_document_hash(b"happy-unclaimed-1"),
            ipfs_cid=compute_ipfs_cid(b"happy-unclaimed-1"),
            status=CredentialStatus.ACTIVE,
            tx_hash="0x" + "22" * 32,
        )
        c2 = create_unclaimed_credential(
            institution=self.institution,
            student_email=target_email,
            credential_type="Certificate",
            title="Revoked Workshop",
            issue_date=date(2026, 6, 20),
            document_hash=compute_document_hash(b"happy-unclaimed-2"),
            ipfs_cid=compute_ipfs_cid(b"happy-unclaimed-2"),
            status=CredentialStatus.REVOKED,
            tx_hash="0x" + "33" * 32,
            revoked_at=timezone.now(),
            revocation_reason="Issued in error",
        )

        # (o) Verify unclaimed credential BEFORE claiming
        with patch("apps.verification.views.BlockchainService.verify_credential", return_value={"exists": True, "revoked": False}):
            pre_verify = self.client.get(f"/api/v1/verify/{c1.id}/")
        self.assertEqual(pre_verify.status_code, status.HTTP_200_OK)
        self.assertEqual(pre_verify.data["result"], "VALID")

        # (r) B2 duplicate check catches UNCLAIMED non-revoked credential (c1)
        template = CertificateTemplate.objects.create(
            institution=self.institution,
            name="Test Template",
            image_file="templates/test.png",
            width_px=1200,
            height_px=900,
        )
        for ft in (TemplateFieldType.NAME, TemplateFieldType.ROLL_NO, TemplateFieldType.QR):
            TemplateField.objects.create(
                template=template,
                field_type=ft,
                x_pct=10,
                y_pct=10,
                w_pct=20,
                h_pct=20,
            )
        xlsx_bytes = _make_xlsx_bytes([
            [target_email, "Fresh Student", "101", "B.E. Computer Science", "A", "2026-06-15"],
        ])
        upload = SimpleUploadedFile("test.xlsx", xlsx_bytes, content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        val_result = parse_and_validate_excel(upload, template)
        self.assertEqual(val_result["invalid_rows"], 1)
        self.assertEqual(val_result["errors"][0]["column"], "course")

        # (m) Register student, send code, verify -> auto-claims 2 credentials
        reg = self.client.post(
            "/api/v1/auth/register/",
            {"email": target_email, "password": "StrongPassword123!", "role": UserRole.STUDENT},
            format="json",
        )
        self.assertEqual(reg.status_code, status.HTTP_201_CREATED)

        student_user = User.objects.get(email=target_email)
        self.client.credentials(HTTP_AUTHORIZATION=_auth_header(student_user))

        mail.outbox.clear()
        send_resp = self.client.post("/api/v1/auth/email/send-code/", {}, format="json")
        self.assertEqual(send_resp.status_code, status.HTTP_200_OK)
        code = _extract_code_from_outbox()

        verify_resp = self.client.post("/api/v1/auth/email/verify/", {"code": code}, format="json")
        self.assertEqual(verify_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(verify_resp.data["verified"])
        self.assertEqual(verify_resp.data["claimed_count"], 2)

        # Student dashboard now shows both credentials
        dash = self.client.get("/api/v1/student/credentials/")
        dash_items = dash.data["results"] if isinstance(dash.data, dict) else dash.data
        self.assertEqual(len(dash_items), 2)

        # (n) Idempotent claim call returns 0
        claim_again = self.client.post("/api/v1/credentials/claim/", {}, format="json")
        self.assertEqual(claim_again.status_code, status.HTTP_200_OK)
        self.assertEqual(claim_again.data["claimed_count"], 0)

        # Claimable count is now 0
        cnt_resp = self.client.get("/api/v1/credentials/claimable-count/")
        self.assertEqual(cnt_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(cnt_resp.data["count"], 0)

        # (p) Revoked unclaimed credential keeps status REVOKED after claiming
        c2.refresh_from_db()
        self.assertEqual(c2.claim_status, ClaimStatus.CLAIMED)
        self.assertEqual(c2.status, CredentialStatus.REVOKED)

        # (o) Claimed credential still verifies the exact same way
        self.client.credentials()
        with patch("apps.verification.views.BlockchainService.verify_credential", return_value={"exists": True, "revoked": False}):
            post_verify = self.client.get(f"/api/v1/verify/{c1.id}/")
        self.assertEqual(post_verify.status_code, status.HTTP_200_OK)
        self.assertEqual(post_verify.data["result"], "VALID")

        # (q) Standard claimed credential creation sets claim_status=CLAIMED
        student_profile = StudentProfile.objects.get(user=student_user)
        c3 = Credential.objects.create(
            student=student_profile,
            institution=self.institution,
            credential_type="Certificate",
            title="Regular Claimed",
            issue_date=date(2026, 7, 1),
            document_hash=compute_document_hash(b"regular-claimed"),
            ipfs_cid=compute_ipfs_cid(b"regular-claimed"),
            status=CredentialStatus.ACTIVE,
        )
        self.assertEqual(c3.claim_status, ClaimStatus.CLAIMED)
        self.assertEqual(c3.student_email, target_email)
