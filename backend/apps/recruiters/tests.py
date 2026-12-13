"""
Tests for Phase 13 — Recruiter / Career Platform & Public Student Profiles.

Test ordering:
  1. Negative cases first (401, 403, 404 private profile, REVOKED exclusion,
     forbidden PII absence, cross-student isolation, throttling 429).
  2. Happy path end-to-end (student opt-in -> recruiter profile -> search ->
     public profile -> recruiter verify -> verification history).

No Ganache node is required; blockchain verification calls are mocked.
"""

import uuid
from datetime import date
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User, UserRole
from apps.credentials.models import Credential, CredentialStatus
from apps.institutions.models import Institution, InstitutionStatus, InstitutionType
from apps.recruiters.models import RecruiterProfile
from apps.students.models import StudentProfile
from apps.students.throttling import PublicProfileRateThrottle
from apps.verification.models import VerificationRecord, VerificationResult


def auth_header(user):
    refresh = RefreshToken.for_user(user)
    return f'Bearer {refresh.access_token}'


UNLIMITED_THROTTLE_SETTINGS = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'EXCEPTION_HANDLER': 'apps.accounts.exceptions.custom_exception_handler',
    'DEFAULT_THROTTLE_CLASSES': (
        'rest_framework.throttling.AnonRateThrottle',
        'rest_framework.throttling.UserRateThrottle',
    ),
    'DEFAULT_THROTTLE_RATES': {
        'anon': '10000/day',
        'user': '10000/day',
        'verification': '10000/minute',
        'public_profile': '10000/minute',
        'recruiter_search': '10000/minute',
    },
}


class RecruiterTestDataMixin:
    def setUp(self):
        super().setUp()
        cache.clear()

        self.student_user = User.objects.create_user(
            email='alice@student.educhain.local',
            password='Password123!',
            role=UserRole.STUDENT,
            phone_number='+919876543210',
        )
        # Default public_profile_enabled must stay False
        self.student_profile = StudentProfile.objects.create(
            user=self.student_user,
            full_name='Alice Candidate',
            roll_number='ROLL-2026-001',
            date_of_birth=date(2004, 5, 10),
            wallet_address='0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1',
        )

        self.other_student_user = User.objects.create_user(
            email='bob@student.educhain.local',
            password='Password123!',
            role=UserRole.STUDENT,
        )
        self.other_student_profile = StudentProfile.objects.create(
            user=self.other_student_user,
            full_name='Bob Private',
        )

        self.issuer_user = User.objects.create_user(
            email='issuer@stateu.edu',
            password='Password123!',
            role=UserRole.ISSUER,
        )

        self.recruiter_user = User.objects.create_user(
            email='recruiter@techcorp.com',
            password='Password123!',
            role=UserRole.RECRUITER,
        )

        self.institution = Institution.objects.create(
            name='State University of Example',
            institution_type=InstitutionType.UNIVERSITY,
            official_email_domain='stateu.edu',
            registration_number=f'AICTE-{uuid.uuid4().hex[:6]}',
            proof_document='stateu/proof.pdf',
            wallet_address='0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B',
            status=InstitutionStatus.APPROVED,
            trust_tier=1,
        )

        self.active_credential = Credential.objects.create(
            student=self.student_profile,
            institution=self.institution,
            credential_type='Degree',
            title='B.Tech in Computer Science',
            issue_date=date(2026, 6, 15),
            document_hash='0x' + 'a1' * 32,
            ipfs_cid='QmActiveCredentialCID00000000000000000000',
            status=CredentialStatus.ACTIVE,
            tx_hash='0x' + 'b1' * 32,
        )

        self.revoked_credential = Credential.objects.create(
            student=self.student_profile,
            institution=self.institution,
            credential_type='Diploma',
            title='Revoked Data Analytics Diploma',
            issue_date=date(2025, 11, 1),
            document_hash='0x' + 'c2' * 32,
            ipfs_cid='QmRevokedCredentialCID0000000000000000000',
            status=CredentialStatus.REVOKED,
            tx_hash='0x' + 'd2' * 32,
            revocation_reason='Academic misconduct',
        )

        self.pending_credential = Credential.objects.create(
            student=self.student_profile,
            institution=self.institution,
            credential_type='Certificate',
            title='Pending Cloud Certificate',
            issue_date=date(2026, 7, 1),
            document_hash='0x' + 'e3' * 32,
            ipfs_cid='QmPendingCredentialCID0000000000000000000',
            status=CredentialStatus.PENDING,
        )


@override_settings(REST_FRAMEWORK=UNLIMITED_THROTTLE_SETTINGS)
class RecruiterNegativeTests(RecruiterTestDataMixin, APITestCase):
    """
    Negative test cases for recruiter & public student profile endpoints.
    """

    def test_1_unauthenticated_recruiter_endpoints_return_401(self):
        """1. Unauthenticated request to recruiter endpoints returns 401."""
        endpoints = [
            ('get', '/api/v1/recruiter/profile/'),
            ('post', '/api/v1/recruiter/profile/'),
            ('patch', '/api/v1/recruiter/profile/'),
            ('get', '/api/v1/recruiter/candidates/'),
            ('get', f'/api/v1/recruiter/verify/{self.active_credential.id}/'),
            ('get', '/api/v1/recruiter/verifications/'),
        ]
        for method, url in endpoints:
            resp = getattr(self.client, method)(url, {}, format='json')
            self.assertEqual(
                resp.status_code,
                status.HTTP_401_UNAUTHORIZED,
                f"Expected 401 for unauthenticated {method.upper()} {url}, got {resp.status_code}",
            )

    def test_2_student_or_issuer_calling_recruiter_endpoints_returns_403(self):
        """2. A STUDENT or ISSUER calling recruiter endpoints returns 403."""
        endpoints = [
            ('get', '/api/v1/recruiter/profile/'),
            ('post', '/api/v1/recruiter/profile/'),
            ('patch', '/api/v1/recruiter/profile/'),
            ('get', '/api/v1/recruiter/candidates/'),
            ('get', f'/api/v1/recruiter/verify/{self.active_credential.id}/'),
            ('get', '/api/v1/recruiter/verifications/'),
        ]
        for user in (self.student_user, self.issuer_user):
            self.client.credentials(HTTP_AUTHORIZATION=auth_header(user))
            for method, url in endpoints:
                resp = getattr(self.client, method)(
                    url,
                    {'company_name': 'Blocked Corp'},
                    format='json',
                )
                self.assertEqual(
                    resp.status_code,
                    status.HTTP_403_FORBIDDEN,
                    f"Expected 403 for {user.role} on {method.upper()} {url}, got {resp.status_code}",
                )

    def test_3_private_profile_returns_404_and_excluded_from_search(self):
        """3. A profile with public_profile_enabled=false returns 404 and never appears in search."""
        self.assertFalse(self.student_profile.public_profile_enabled)

        # Public endpoint returns 404 (not 403)
        pub_resp = self.client.get(f'/api/v1/student/profile/public/{self.student_profile.id}/')
        self.assertEqual(pub_resp.status_code, status.HTTP_404_NOT_FOUND)

        # Candidate search never includes private profiles
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.recruiter_user))
        search_resp = self.client.get('/api/v1/recruiter/candidates/?q=Computer')
        self.assertEqual(search_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(search_resp.data['count'], 0)
        self.assertEqual(search_resp.data['results'], [])

    def test_4_revoked_and_pending_credentials_excluded_from_public_profile_and_search(self):
        """4. A REVOKED (or PENDING) credential never appears on the public profile or in search."""
        self.student_profile.public_profile_enabled = True
        self.student_profile.save(update_fields=['public_profile_enabled'])

        # Check public profile
        pub_resp = self.client.get(f'/api/v1/student/profile/public/{self.student_profile.id}/')
        self.assertEqual(pub_resp.status_code, status.HTTP_200_OK)
        cred_ids = [c['id'] for c in pub_resp.data['credentials']]
        self.assertIn(str(self.active_credential.id), cred_ids)
        self.assertNotIn(str(self.revoked_credential.id), cred_ids)
        self.assertNotIn(str(self.pending_credential.id), cred_ids)

        # Searching specifically by the REVOKED credential's title must return 0 matches
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.recruiter_user))
        revoked_search = self.client.get('/api/v1/recruiter/candidates/?q=Revoked Data Analytics')
        self.assertEqual(revoked_search.status_code, status.HTTP_200_OK)
        self.assertEqual(revoked_search.data['count'], 0)
        self.assertEqual(revoked_search.data['results'], [])

        # Searching by ACTIVE credential's title finds the student, but only lists ACTIVE credentials
        active_search = self.client.get('/api/v1/recruiter/candidates/?q=Computer Science')
        self.assertEqual(active_search.status_code, status.HTTP_200_OK)
        self.assertEqual(active_search.data['count'], 1)
        returned_creds = active_search.data['results'][0]['credentials']
        returned_ids = [c['id'] for c in returned_creds]
        self.assertEqual(returned_ids, [str(self.active_credential.id)])

    def test_5_public_response_omits_all_forbidden_pii_fields(self):
        """5. The public response contains none of the forbidden PII fields (assert keys are absent)."""
        self.student_profile.public_profile_enabled = True
        self.student_profile.save(update_fields=['public_profile_enabled'])

        pub_resp = self.client.get(f'/api/v1/student/profile/public/{self.student_profile.id}/')
        self.assertEqual(pub_resp.status_code, status.HTTP_200_OK)

        forbidden_keys = {
            'email',
            'phone',
            'phone_number',
            'date_of_birth',
            'roll_number',
            'wallet_address',
            'document_hash',
            'ipfs_cid',
            'tx_hash',
        }

        for key in forbidden_keys:
            self.assertNotIn(key, pub_resp.data, f"Forbidden key '{key}' leaked at profile root")

        self.assertEqual(set(pub_resp.data.keys()), {'id', 'full_name', 'credentials'})
        self.assertEqual(len(pub_resp.data['credentials']), 1)

        cred_obj = pub_resp.data['credentials'][0]
        for key in forbidden_keys:
            self.assertNotIn(key, cred_obj, f"Forbidden key '{key}' leaked in credential item")

        self.assertEqual(
            set(cred_obj.keys()),
            {'id', 'title', 'credential_type', 'institution_name', 'issuer_trust_tier', 'issue_date'},
        )

    def test_6_student_cannot_toggle_another_students_profile(self):
        """6. A student cannot toggle another student's profile."""
        self.assertFalse(self.other_student_profile.public_profile_enabled)

        # Student A tries to send Student B's id/user in PATCH /api/v1/student/profile/
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.student_user))
        resp = self.client.patch(
            '/api/v1/student/profile/',
            {
                'id': str(self.other_student_profile.id),
                'user': str(self.other_student_user.id),
                'public_profile_enabled': True,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        # Only Student A's profile changed; Student B's profile stays False
        self.student_profile.refresh_from_db()
        self.other_student_profile.refresh_from_db()
        self.assertTrue(self.student_profile.public_profile_enabled)
        self.assertFalse(self.other_student_profile.public_profile_enabled)


class PublicProfileThrottleTests(RecruiterTestDataMixin, APITestCase):
    """
    7. The throttle triggers on the public profile endpoint.
    """

    def test_7_public_profile_throttle_triggers_429(self):
        self.student_profile.public_profile_enabled = True
        self.student_profile.save(update_fields=['public_profile_enabled'])

        cache.clear()
        original_rate = getattr(PublicProfileRateThrottle, 'rate', None)
        PublicProfileRateThrottle.rate = '3/minute'
        PublicProfileRateThrottle.num_requests = 3
        PublicProfileRateThrottle.duration = 60

        try:
            url = f'/api/v1/student/profile/public/{self.student_profile.id}/'
            for i in range(3):
                resp = self.client.get(url)
                self.assertEqual(
                    resp.status_code,
                    status.HTTP_200_OK,
                    f"Request {i + 1} expected 200, got {resp.status_code}",
                )

            throttled_resp = self.client.get(url)
            self.assertEqual(throttled_resp.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        finally:
            if original_rate is not None:
                PublicProfileRateThrottle.rate = original_rate
            elif hasattr(PublicProfileRateThrottle, 'rate'):
                del PublicProfileRateThrottle.rate
            for attr in ('num_requests', 'duration'):
                if hasattr(PublicProfileRateThrottle, attr):
                    delattr(PublicProfileRateThrottle, attr)
            cache.clear()


@override_settings(REST_FRAMEWORK=UNLIMITED_THROTTLE_SETTINGS)
class RecruiterHappyPathTests(RecruiterTestDataMixin, APITestCase):
    """
    Happy path:
    Student enables profile -> Recruiter creates/updates profile -> finds student
    via search -> opens public profile -> verifies credential (VerificationRecord
    with recruiter as verifier is created) -> sees it in verification history.
    """

    @patch('apps.verification.views.BlockchainService.verify_credential')
    def test_end_to_end_recruiter_discovery_and_verification(self, mock_verify):
        mock_verify.return_value = {
            'exists': True,
            'revoked': False,
            'issuer': self.institution.wallet_address,
            'document_hash': self.active_credential.document_hash,
            'issued_on': 1770000000,
        }

        # Step 1: Student enables public profile
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.student_user))
        toggle_resp = self.client.patch(
            '/api/v1/student/profile/',
            {'public_profile_enabled': True},
            format='json',
        )
        self.assertEqual(toggle_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(toggle_resp.data['public_profile_enabled'])

        # Step 2: Recruiter creates & updates RecruiterProfile
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.recruiter_user))
        missing_resp = self.client.get('/api/v1/recruiter/profile/')
        self.assertEqual(missing_resp.status_code, status.HTTP_404_NOT_FOUND)

        create_resp = self.client.post(
            '/api/v1/recruiter/profile/',
            {'company_name': 'TechCorp Inc', 'company_domain': 'techcorp.com'},
            format='json',
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(create_resp.data['company_name'], 'TechCorp Inc')
        self.assertTrue(RecruiterProfile.objects.filter(user=self.recruiter_user).exists())

        patch_resp = self.client.patch(
            '/api/v1/recruiter/profile/',
            {'company_name': 'TechCorp Global'},
            format='json',
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data['company_name'], 'TechCorp Global')

        # Step 3: Recruiter searches for candidate by institution or credential title
        search_resp = self.client.get('/api/v1/recruiter/candidates/?q=State University')
        self.assertEqual(search_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(search_resp.data['count'], 1)
        candidate = search_resp.data['results'][0]
        self.assertEqual(candidate['id'], str(self.student_profile.id))
        self.assertEqual(candidate['full_name'], 'Alice Candidate')

        # Step 4: Recruiter opens the public profile
        pub_resp = self.client.get(f"/api/v1/student/profile/public/{candidate['id']}/")
        self.assertEqual(pub_resp.status_code, status.HTTP_200_OK)
        cred_id = pub_resp.data['credentials'][0]['id']
        self.assertEqual(cred_id, str(self.active_credential.id))

        # Step 5: Recruiter verifies the credential via recruiter endpoint
        verify_resp = self.client.get(f'/api/v1/recruiter/verify/{cred_id}/')
        self.assertEqual(verify_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(verify_resp.data['result'], VerificationResult.VALID)
        self.assertEqual(verify_resp.data['title'], 'B.Tech in Computer Science')

        # Assert VerificationRecord was created with verifier=recruiter_user
        record = VerificationRecord.objects.get(
            credential=self.active_credential,
            verifier=self.recruiter_user,
        )
        self.assertEqual(record.result, VerificationResult.VALID)

        # Step 6: Recruiter sees the record in GET /api/v1/recruiter/verifications/
        history_resp = self.client.get('/api/v1/recruiter/verifications/')
        self.assertEqual(history_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(history_resp.data), 1)
        self.assertEqual(history_resp.data[0]['id'], str(record.id))
        self.assertEqual(history_resp.data[0]['credential_title'], 'B.Tech in Computer Science')
        self.assertEqual(history_resp.data[0]['institution_name'], 'State University of Example')

