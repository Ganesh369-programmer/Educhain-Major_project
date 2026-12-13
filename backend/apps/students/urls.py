from django.urls import path
from apps.students.views import (
    StudentCredentialListView,
    CreateCredentialShareView,
    ListCredentialSharesView,
    StudentProfileView,
    PublicStudentProfileView,
)

urlpatterns = [
    path('credentials/', StudentCredentialListView.as_view(), name='student_credentials'),
    path('credentials/<uuid:id>/share/', CreateCredentialShareView.as_view(), name='student_credential_share'),
    path('credentials/<uuid:id>/shares/', ListCredentialSharesView.as_view(), name='student_credential_shares'),
    path('profile/', StudentProfileView.as_view(), name='student_profile'),
    path('profile/public/<str:student_id>/', PublicStudentProfileView.as_view(), name='student_public_profile'),
]
