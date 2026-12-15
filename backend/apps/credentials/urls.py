from django.urls import path
from apps.credentials.views import (
    IssueCredentialView,
    IssueBatchCredentialView,
    BatchStatusView,
    CredentialListView,
    CredentialDetailView,
    RevokeCredentialView,
    ClaimCredentialsView,
    ClaimableCountView,
)

urlpatterns = [
    path('', CredentialListView.as_view(), name='credential_list'),
    path('issue/', IssueCredentialView.as_view(), name='credential_issue'),
    path('issue-batch/', IssueBatchCredentialView.as_view(), name='credential_issue_batch'),
    path('issue-batch/<uuid:batch_id>/status/', BatchStatusView.as_view(), name='credential_batch_status'),
    path('claim/', ClaimCredentialsView.as_view(), name='credential_claim'),
    path('claimable-count/', ClaimableCountView.as_view(), name='credential_claimable_count'),
    path('<uuid:id>/', CredentialDetailView.as_view(), name='credential_detail'),
    path('<uuid:id>/revoke/', RevokeCredentialView.as_view(), name='credential_revoke'),
]
