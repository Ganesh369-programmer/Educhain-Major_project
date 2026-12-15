from django.urls import path
from apps.bulk_issuance.views import (
    SampleSheetDownloadView,
    BulkValidateView,
    BulkPreviewView,
)

urlpatterns = [
    path('sample-sheet/', SampleSheetDownloadView.as_view(), name='bulk_sample_sheet'),
    path('validate/', BulkValidateView.as_view(), name='bulk_validate'),
    path('preview/', BulkPreviewView.as_view(), name='bulk_preview'),
]
