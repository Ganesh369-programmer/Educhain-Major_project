from django.urls import path
from apps.recruiters.views import (
    RecruiterProfileView,
    CandidateSearchView,
    RecruiterVerifyCredentialView,
    RecruiterVerificationHistoryView,
)

urlpatterns = [
    path('profile/', RecruiterProfileView.as_view(), name='recruiter_profile'),
    path('candidates/', CandidateSearchView.as_view(), name='recruiter_candidates'),
    path('verify/<uuid:credential_id>/', RecruiterVerifyCredentialView.as_view(), name='recruiter_verify'),
    path('verifications/', RecruiterVerificationHistoryView.as_view(), name='recruiter_verifications'),
]
