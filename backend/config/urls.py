"""
URL configuration for Educhain project.
Routes mirror docs/API_SPECIFICATION.md with both /api/ and /api/v1/ prefixes supported.
"""

from django.contrib import admin
from django.urls import path, include
from apps.accounts.views import CurrentUserView

urlpatterns = [
    path('admin/', admin.site.urls),

    # Auth routes (/api/auth/ and /api/v1/auth/)
    path('api/auth/', include('apps.accounts.urls')),
    path('api/v1/auth/', include('apps.accounts.urls')),

    # User profile routes (/api/users/me/ and /api/v1/users/me/)
    path('api/users/me/', CurrentUserView.as_view(), name='api_user_me'),
    path('api/v1/users/me/', CurrentUserView.as_view(), name='api_v1_user_me'),

    # Feature apps
    path('api/institutions/', include('apps.institutions.urls')),
    path('api/v1/institutions/', include('apps.institutions.urls')),

    # Issuer wallet status routes (/api/issuers/ and /api/v1/issuers/)
    path('api/issuers/', include('apps.institutions.issuers_urls')),
    path('api/v1/issuers/', include('apps.institutions.issuers_urls')),

    # Student routes (/api/student/ and /api/v1/student/)
    path('api/student/', include('apps.students.urls')),
    path('api/v1/student/', include('apps.students.urls')),

    path('api/credentials/', include('apps.credentials.urls')),
    path('api/v1/credentials/', include('apps.credentials.urls')),

    path('api/verification/', include('apps.verification.urls')),
    path('api/v1/verification/', include('apps.verification.urls')),

    # Verification endpoints per API_SPECIFICATION.md: /api/v1/verify/{credential_id}/
    path('api/verify/', include('apps.verification.urls')),
    path('api/v1/verify/', include('apps.verification.urls')),

    # Recruiter routes (/api/recruiter/ and /api/v1/recruiter/)
    path('api/recruiter/', include('apps.recruiters.urls')),
    path('api/v1/recruiter/', include('apps.recruiters.urls')),

    path('api/blockchain/', include('apps.blockchain.urls')),
    path('api/v1/blockchain/', include('apps.blockchain.urls')),

    # Bulk Issuance Template routes (/api/templates/ and /api/v1/templates/)
    path('api/templates/', include('apps.bulk_issuance.urls')),
    path('api/v1/templates/', include('apps.bulk_issuance.urls')),

    # Bulk Issuance Validate & Preview routes (/api/bulk-issuance/ and /api/v1/bulk-issuance/)
    path('api/bulk-issuance/', include('apps.bulk_issuance.bulk_urls')),
    path('api/v1/bulk-issuance/', include('apps.bulk_issuance.bulk_urls')),
]
