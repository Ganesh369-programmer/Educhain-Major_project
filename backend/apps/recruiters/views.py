from django.db.models import Q
from rest_framework import generics, status
from rest_framework.exceptions import APIException, NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.credentials.models import CredentialStatus
from apps.recruiters.models import RecruiterProfile
from apps.recruiters.permissions import IsRecruiter
from apps.recruiters.serializers import (
    RecruiterProfileSerializer,
    RecruiterVerificationRecordSerializer,
)
from apps.recruiters.throttling import CandidateSearchRateThrottle
from apps.students.models import StudentProfile
from apps.students.serializers import PublicStudentProfileSerializer
from apps.verification.models import VerificationRecord
from apps.verification.throttling import VerificationRateThrottle
from apps.verification.views import perform_credential_verification


class ConflictError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "State conflict."
    default_code = "CONFLICT"


class CandidatePagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 50


class RecruiterProfileView(generics.GenericAPIView):
    """
    POST/GET/PATCH /api/v1/recruiter/profile/

    RECRUITER role only — creates, reads, or updates the logged-in recruiter's
    own RecruiterProfile.
    """
    permission_classes = [IsRecruiter]
    serializer_class = RecruiterProfileSerializer

    def _get_own_profile(self, user):
        try:
            return RecruiterProfile.objects.select_related('user').get(user=user)
        except RecruiterProfile.DoesNotExist:
            raise NotFound({
                "detail": "Recruiter profile has not been set up yet.",
                "code": "NOT_FOUND",
            })

    def get(self, request):
        profile = self._get_own_profile(request.user)
        serializer = self.get_serializer(profile)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        if RecruiterProfile.objects.filter(user=request.user).exists():
            raise ConflictError({
                "detail": "Recruiter profile already exists for this account.",
                "code": "CONFLICT",
            })
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = serializer.save(user=request.user)
        return Response(self.get_serializer(profile).data, status=status.HTTP_201_CREATED)

    def patch(self, request):
        profile = self._get_own_profile(request.user)
        serializer = self.get_serializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)


class CandidateSearchView(generics.ListAPIView):
    """
    GET /api/v1/recruiter/candidates/?q=...

    RECRUITER only, paginated, throttled.
    Searches ONLY public student profiles (`public_profile_enabled=True`).
    Optional `?q=` filters by ACTIVE credential title or issuing institution name.
    Returns the exact same limited non-PII fields as the public profile endpoint.
    """
    permission_classes = [IsRecruiter]
    throttle_classes = [CandidateSearchRateThrottle]
    pagination_class = CandidatePagination
    serializer_class = PublicStudentProfileSerializer

    def get_queryset(self):
        qs = StudentProfile.objects.filter(public_profile_enabled=True)
        q = (self.request.query_params.get('q') or '').strip()
        if q:
            # Match ONLY on ACTIVE credentials in a single filter() clause so
            # REVOKED or PENDING credentials never cause a student to appear in search.
            qs = qs.filter(
                Q(credentials__status=CredentialStatus.ACTIVE)
                & (
                    Q(credentials__title__icontains=q)
                    | Q(credentials__institution__name__icontains=q)
                )
            ).distinct()
        return qs.order_by('-created_at')


class RecruiterVerifyCredentialView(APIView):
    """
    GET /api/v1/recruiter/verify/{credential_id}/

    RECRUITER only. Reuses the exact verification logic from
    `apps.verification.views.perform_credential_verification` without duplication,
    while logging the VerificationRecord with `verifier=request.user`.
    """
    permission_classes = [IsRecruiter]
    throttle_classes = [VerificationRateThrottle]

    def get(self, request, credential_id):
        data, http_status = perform_credential_verification(credential_id, request)
        return Response(data, status=http_status)


class RecruiterVerificationHistoryView(generics.ListAPIView):
    """
    GET /api/v1/recruiter/verifications/

    RECRUITER only — lists the logged-in recruiter's own VerificationRecord history.
    """
    permission_classes = [IsRecruiter]
    serializer_class = RecruiterVerificationRecordSerializer

    def get_queryset(self):
        return (
            VerificationRecord.objects
            .filter(verifier=self.request.user)
            .select_related('credential', 'credential__institution')
            .order_by('-verified_at')
        )
