import mimetypes
from django.db import transaction
from django.http import FileResponse
from rest_framework import generics, status
from rest_framework.exceptions import NotFound
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bulk_issuance.models import CertificateTemplate, TemplateField
from apps.bulk_issuance.permissions import IsApprovedIssuer
from apps.bulk_issuance.serializers import (
    CertificateTemplateSerializer,
    CertificateTemplateUploadSerializer,
    TemplateFieldsUpdateSerializer,
    reject_forbidden_wallet_keys,
)


def _get_owned_template_or_404(template_id, institution):
    """
    Plain-English ownership rule:
    Every template belongs strictly to one institution. Looking up by BOTH
    id and institution ensures that another institution's template ID returns
    404 (not 403), so we never leak whether another college's template exists.
    """
    try:
        template = (
            CertificateTemplate.objects
            .prefetch_related('fields')
            .get(pk=template_id, institution=institution)
        )
    except (CertificateTemplate.DoesNotExist, ValueError):
        raise NotFound({"detail": "Certificate template not found.", "code": "NOT_FOUND"})
    return template


class TemplateListCreateView(generics.GenericAPIView):
    """
    GET /api/templates/   — List templates owned by the logged-in APPROVED institution.
    POST /api/templates/  — Upload a new PNG/JPG template (verified & stripped of EXIF).
    """
    permission_classes = [IsApprovedIssuer]
    parser_classes = [MultiPartParser, FormParser]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return CertificateTemplateUploadSerializer
        return CertificateTemplateSerializer

    def get(self, request):
        templates = (
            CertificateTemplate.objects
            .filter(institution=request.issuer_institution)
            .prefetch_related('fields')
            .order_by('-created_at')
        )
        serializer = CertificateTemplateSerializer(templates, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        reject_forbidden_wallet_keys(request.data)

        serializer = CertificateTemplateUploadSerializer(
            data=request.data,
            context={'institution': request.issuer_institution},
        )
        serializer.is_valid(raise_exception=True)
        template = serializer.save()

        return Response(
            CertificateTemplateSerializer(template).data,
            status=status.HTTP_201_CREATED,
        )


class TemplateDetailView(generics.GenericAPIView):
    """
    GET /api/templates/{id}/     — Retrieve one owned template and its fields.
    DELETE /api/templates/{id}/  — Delete an owned template and remove its image file from disk.
    """
    permission_classes = [IsApprovedIssuer]
    serializer_class = CertificateTemplateSerializer

    def get(self, request, id):
        template = _get_owned_template_or_404(id, request.issuer_institution)
        return Response(CertificateTemplateSerializer(template).data, status=status.HTTP_200_OK)

    def delete(self, request, id):
        template = _get_owned_template_or_404(id, request.issuer_institution)
        # Remove the stored image file from disk as well as the DB record
        if template.image_file:
            template.image_file.delete(save=False)
        template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TemplateFieldsUpdateView(generics.GenericAPIView):
    """
    PUT /api/templates/{id}/fields/

    Replaces the entire field list for a template inside one atomic database
    transaction (all-or-nothing: if any field is invalid, nothing is saved).
    Returns the updated template including `is_ready` and `missing_fields`.
    """
    permission_classes = [IsApprovedIssuer]
    serializer_class = TemplateFieldsUpdateSerializer

    def put(self, request, id):
        reject_forbidden_wallet_keys(request.data)
        template = _get_owned_template_or_404(id, request.issuer_institution)

        serializer = self.get_serializer(
            data=request.data,
            context={'template': template},
        )
        serializer.is_valid(raise_exception=True)
        validated_fields = serializer.validated_data['fields']

        # Atomic transaction: either all new fields replace the old ones, or none do.
        with transaction.atomic():
            template.fields.all().delete()
            new_objects = [
                TemplateField(
                    template=template,
                    field_type=item['field_type'],
                    column_name=item.get('column_name'),
                    x_pct=item['x_pct'],
                    y_pct=item['y_pct'],
                    w_pct=item['w_pct'],
                    h_pct=item['h_pct'],
                    font_size_pct=item.get('font_size_pct', 2.5),
                    font_color=item.get('font_color', '#1a1a1a'),
                    alignment=item.get('alignment', 'LEFT'),
                )
                for item in validated_fields
            ]
            if new_objects:
                TemplateField.objects.bulk_create(new_objects)

        # Reload with fresh fields so `is_ready` and `fields` reflect DB state
        template = _get_owned_template_or_404(template.id, request.issuer_institution)
        return Response(CertificateTemplateSerializer(template).data, status=status.HTTP_200_OK)


class TemplateImageView(APIView):
    """
    GET /api/templates/{id}/image/

    Streams the template image ONLY to the owning approved institution.
    Templates are never public.
    """
    permission_classes = [IsApprovedIssuer]

    def get(self, request, id):
        template = _get_owned_template_or_404(id, request.issuer_institution)
        if not template.image_file:
            raise NotFound({"detail": "Template image file not found.", "code": "NOT_FOUND"})

        content_type, _ = mimetypes.guess_type(template.image_file.name)
        return FileResponse(
            template.image_file.open('rb'),
            content_type=content_type or 'application/octet-stream',
        )
