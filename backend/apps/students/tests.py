import uuid
from datetime import date, timedelta
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User, UserRole
from apps.credentials.models import Credential, CredentialStatus, CredentialShare
from apps.institutions.models import Institution, InstitutionStatus, InstitutionType
from apps.students.models import StudentProfile


def auth_header(user):
    refresh = RefreshToken.for_user(user)
    return f'Bearer {refresh.access_token}'


def create_student_user(email='student@test.local', name='Test Student'):
    user = User.objects.create_user(
        email=email,
        password='Password123!',
        role=UserRole.STUDENT,
    )
    profile = StudentProfile.objects.create(user=user, full_name=name)
    return user, profile


def create_institution():
    return Institution.objects.create(
        name='Test University',
        institution_type=InstitutionType.UNIVERSITY,
        official_email_domain='testu.edu',
        registration_number=f'REG-{uuid.uuid4().hex[:6]}',
        wallet_address='0x' + '1' * 40,
        status=InstitutionStatus.APPROVED,
    )


class CredentialShareCreationTests(APITestCase):
    """
    Tests for POST /api/v1/student/credentials/{id}/share/
    Requirements:
    1. Unauthenticated request returns 401.
    2. A student who does NOT own the credential gets 403 or 404.
    3. An ISSUER or RECRUITER role gets 403.
    4. The owner creates a share with visible_fields=["title","institution_name"]
       and gets 201 with share_token, public_url, qr_code_url.
    5. Invalid visible_fields (an unknown field name) returns 400.
    """

    def setUp(self):
        self.owner_user, self.owner_profile = create_student_user(
            email='owner@test.local',
            name='Owner Student',
        )
        self.other_user, self.other_profile = create_student_user(
            email='other@test.local',
            name='Other Student',
        )
        self.issuer_user = User.objects.create_user(
            email='issuer@test.local',
            password='Password123!',
            role=UserRole.ISSUER,
        )
        self.recruiter_user = User.objects.create_user(
            email='recruiter@test.local',
            password='Password123!',
            role=UserRole.RECRUITER,
        )
        self.institution = create_institution()

        self.credential = Credential.objects.create(
            student=self.owner_profile,
            institution=self.institution,
            credential_type='Degree',
            title='B.S. in Computer Science',
            issue_date=date(2025, 5, 20),
            document_hash='0x' + 'a' * 64,
            status=CredentialStatus.ACTIVE,
        )

        self.share_url = f'/api/v1/student/credentials/{self.credential.id}/share/'

    def test_unauthenticated_request_returns_401(self):
        """1. Unauthenticated request returns 401."""
        response = self.client.post(self.share_url, {}, format='json')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_non_owner_student_gets_403_or_404(self):
        """2. A student who does NOT own the credential gets 403 or 404."""
        response = self.client.post(
            self.share_url,
            {'visible_fields': ['title']},
            HTTP_AUTHORIZATION=auth_header(self.other_user),
            format='json',
        )
        self.assertIn(
            response.status_code,
            [status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND],
        )

    def test_issuer_or_recruiter_role_gets_403(self):
        """3. An ISSUER or RECRUITER role gets 403."""
        for user in [self.issuer_user, self.recruiter_user]:
            response = self.client.post(
                self.share_url,
                {'visible_fields': ['title']},
                HTTP_AUTHORIZATION=auth_header(user),
                format='json',
            )
            self.assertEqual(
                response.status_code,
                status.HTTP_403_FORBIDDEN,
                f"Expected 403 for role {user.role}, got {response.status_code}",
            )

    def test_owner_creates_share_success(self):
        """
        4. The owner creates a share with visible_fields=["title","institution_name"]
           and gets 201 with share_token, public_url, qr_code_url.
        """
        payload = {
            'visible_fields': ['title', 'institution_name'],
            'expires_at': (timezone.now() + timedelta(days=7)).isoformat(),
        }
        response = self.client.post(
            self.share_url,
            payload,
            HTTP_AUTHORIZATION=auth_header(self.owner_user),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn('share_token', response.data)
        self.assertTrue(response.data['share_token'])
        self.assertIn('public_url', response.data)
        self.assertIn(response.data['share_token'], response.data['public_url'])
        self.assertIn('qr_code_url', response.data)
        self.assertEqual(response.data['visible_fields'], ['title', 'institution_name'])

        # Check DB persistence
        share = CredentialShare.objects.get(share_token=response.data['share_token'])
        self.assertEqual(share.credential_id, self.credential.id)
        self.assertEqual(share.visible_fields, ['title', 'institution_name'])

    def test_invalid_visible_fields_returns_400(self):
        """5. Invalid visible_fields (unknown or PII field names) returns 400."""
        for bad_fields in (
            ['title', 'unknown_field_xyz', 'malicious_attribute'],
            ['title', 'email', 'roll_number'],
        ):
            response = self.client.post(
                self.share_url,
                {'visible_fields': bad_fields},
                HTTP_AUTHORIZATION=auth_header(self.owner_user),
                format='json',
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
