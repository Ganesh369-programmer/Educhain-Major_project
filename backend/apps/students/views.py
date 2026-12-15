import secrets
from rest_framework import generics, permissions, status, serializers
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.credentials.models import Credential, CredentialShare
from apps.credentials.serializers import CredentialSerializer, CredentialShareSerializer
from apps.students.models import StudentProfile
from apps.students.permissions import IsStudent
from apps.students.serializers import (
    StudentProfileSerializer,
    PublicStudentProfileSerializer,
)
from apps.students.throttling import PublicProfileRateThrottle
from apps.verification.views import ALLOWED_SHARE_FIELDS


class StudentCredentialListView(generics.ListAPIView):
    """
    GET /api/v1/student/credentials/
    Returns the list of credentials issued to the currently authenticated student.
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = CredentialSerializer

    def get_queryset(self):
        user = self.request.user
        if user.role != UserRole.STUDENT:
            return Credential.objects.none()
        return Credential.objects.filter(student__user=user).select_related('institution').order_by('-created_at')


class CreateCredentialShareSerializer(serializers.Serializer):
    visible_fields = serializers.ListField(
        child=serializers.CharField(),
        required=False,
        default=['credential_type', 'title', 'institution_name', 'issue_date', 'issuer_trust_tier'],
    )
    expires_at = serializers.DateTimeField(required=False, allow_null=True)

    def validate_visible_fields(self, value):
        """
        Enforce the exact same allow-list used by VerifySharedCredentialView._FIELD_MAP
        so unknown or private PII fields (email, roll_number, etc.) are rejected with 400.
        """
        invalid = [f for f in value if f not in ALLOWED_SHARE_FIELDS]
        if invalid:
            raise serializers.ValidationError(
                f"Invalid visible_fields: {', '.join(invalid)}. "
                f"Allowed fields are: {', '.join(ALLOWED_SHARE_FIELDS)}."
            )
        return value


class CreateCredentialShareView(generics.GenericAPIView):
    """
    POST /api/v1/student/credentials/{id}/share/
    Authenticated STUDENT only — must own the credential.
    Generates a unique share_token, sets visible_fields and optional expiry,
    and returns { share_token, public_url, qr_code_url, ... }.
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = CreateCredentialShareSerializer

    def post(self, request, id):
        if request.user.role != UserRole.STUDENT:
            raise PermissionDenied({
                "detail": "Only student accounts can share credentials.",
                "code": "FORBIDDEN",
            })

        try:
            credential = Credential.objects.select_related('student__user').get(pk=id)
        except (Credential.DoesNotExist, ValueError):
            raise NotFound({"detail": "Credential not found.", "code": "NOT_FOUND"})

        # Null-safe: unclaimed credentials (student=None) cannot be shared by anyone.
        if not credential.student_id or credential.student.user_id != request.user.id:
            raise PermissionDenied({
                "detail": "You do not own this credential.",
                "code": "FORBIDDEN",
            })

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        visible_fields = data.get(
            'visible_fields',
            ['credential_type', 'title', 'institution_name', 'issue_date', 'issuer_trust_tier'],
        )
        expires_at = data.get('expires_at')

        # Generate secure unique share token
        share_token = secrets.token_urlsafe(24)

        share = CredentialShare.objects.create(
            credential=credential,
            share_token=share_token,
            visible_fields=visible_fields,
            expires_at=expires_at,
        )

        public_url = f"/verify/shared/{share.share_token}"
        qr_code_url = public_url

        return Response({
            "id": str(share.id),
            "share_token": share.share_token,
            "public_url": public_url,
            "qr_code_url": qr_code_url,
            "visible_fields": share.visible_fields,
            "expires_at": share.expires_at,
            "created_at": share.created_at,
        }, status=status.HTTP_201_CREATED)


class ListCredentialSharesView(generics.ListAPIView):
    """
    GET /api/v1/student/credentials/{id}/shares/
    Authenticated STUDENT only — lists previously generated shares for a credential they own.
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = CredentialShareSerializer

    def get_queryset(self):
        user = self.request.user
        if user.role != UserRole.STUDENT:
            return CredentialShare.objects.none()

        credential_id = self.kwargs.get('id')
        try:
            credential = Credential.objects.get(pk=credential_id, student__user=user)
        except (Credential.DoesNotExist, ValueError):
            return CredentialShare.objects.none()

        return CredentialShare.objects.filter(credential=credential).order_by('-created_at')


class StudentProfileView(generics.RetrieveUpdateAPIView):
    """
    GET /api/v1/student/profile/
    PATCH /api/v1/student/profile/

    Authenticated STUDENT only — reads or updates ONLY the logged-in student's
    own StudentProfile (specifically toggling `public_profile_enabled`).
    Never accepts another student's ID, so one student cannot toggle another's profile.
    """
    permission_classes = [IsStudent]
    serializer_class = StudentProfileSerializer
    http_method_names = ['get', 'patch', 'head', 'options']

    def get_object(self):
        profile, _ = StudentProfile.objects.get_or_create(
            user=self.request.user,
            defaults={'full_name': self.request.user.email.split('@')[0]},
        )
        return profile


class PublicStudentProfileView(APIView):
    """
    GET /api/v1/student/profile/public/{student_id}/

    PUBLIC endpoint — no authentication required, rate-limited by IP.
    Returns the student's public career profile (full_name + ACTIVE credentials)
    ONLY when `public_profile_enabled=True`.
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [PublicProfileRateThrottle]

    def get(self, request, student_id):
        # Why we return 404 (Not Found) instead of 403 (Forbidden) for private profiles:
        # Returning 403 would confirm to an unauthenticated caller that a student
        # account with this UUID exists on the platform (information disclosure /
        # user enumeration). Returning 404 makes a private profile completely
        # indistinguishable from an ID that does not exist at all.
        try:
            profile = StudentProfile.objects.get(
                pk=student_id,
                public_profile_enabled=True,
            )
        except (StudentProfile.DoesNotExist, ValueError):
            raise NotFound({
                "detail": "Public profile not found.",
                "code": "NOT_FOUND",
            })

        serializer = PublicStudentProfileSerializer(profile)
        return Response(serializer.data, status=status.HTTP_200_OK)
