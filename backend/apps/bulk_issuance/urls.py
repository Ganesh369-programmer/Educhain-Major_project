from django.urls import path
from apps.bulk_issuance.views import (
    TemplateListCreateView,
    TemplateDetailView,
    TemplateFieldsUpdateView,
    TemplateImageView,
)

urlpatterns = [
    path('', TemplateListCreateView.as_view(), name='template_list_create'),
    path('<uuid:id>/', TemplateDetailView.as_view(), name='template_detail'),
    path('<uuid:id>/fields/', TemplateFieldsUpdateView.as_view(), name='template_fields_update'),
    path('<uuid:id>/image/', TemplateImageView.as_view(), name='template_image'),
]
