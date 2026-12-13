import io
import re
import uuid
import warnings
from collections import Counter

from django.core.files.base import ContentFile
from PIL import Image, UnidentifiedImageError
from rest_framework import serializers

from apps.bulk_issuance.models import (
    CertificateTemplate,
    TemplateField,
    TemplateFieldType,
    TextAlignment,
)

MAX_TEMPLATE_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
MIN_IMAGE_WIDTH_PX = 1200
MAX_IMAGE_DIMENSION_PX = 6000
MAX_IMAGE_PIXELS = MAX_IMAGE_DIMENSION_PX * MAX_IMAGE_DIMENSION_PX  # 36,000,000 px
MAX_TEMPLATES_PER_INSTITUTION = 10
MAX_CUSTOM_FIELDS = 5

HEX_COLOR_RE = re.compile(r'^#[0-9a-fA-F]{6}$')
CUSTOM_COLUMN_RE = re.compile(r'^[A-Za-z0-9_]{1,40}$')
FORBIDDEN_KEY_FIELDS = frozenset({
    'private_key',
    'encrypted_private_key',
    'wallet_address',
    'registered_wallet_address',
})


def reject_forbidden_wallet_keys(raw_data):
    """
    Plain-English security rule:
    Template endpoints must never accept private keys or wallet addresses.
    If any forbidden key is present in the request payload, reject immediately.
    """
    if hasattr(raw_data, 'keys'):
        found = FORBIDDEN_KEY_FIELDS.intersection(set(raw_data.keys()))
        if found:
            raise serializers.ValidationError({
                "detail": f"Forbidden field(s) not allowed on template endpoints: {', '.join(sorted(found))}."
            })


class TemplateFieldSerializer(serializers.ModelSerializer):
    """Read-only serializer for returning saved TemplateField boxes."""
    id = serializers.UUIDField(read_only=True)

    class Meta:
        model = TemplateField
        fields = (
            'id',
            'field_type',
            'column_name',
            'x_pct',
            'y_pct',
            'w_pct',
            'h_pct',
            'font_size_pct',
            'font_color',
            'alignment',
        )
        read_only_fields = fields


class CertificateTemplateSerializer(serializers.ModelSerializer):
    """
    Returns template metadata, owner-only image URL, readiness status, and placed fields.
    """
    id = serializers.UUIDField(read_only=True)
    image_url = serializers.SerializerMethodField()
    is_ready = serializers.BooleanField(read_only=True)
    missing_fields = serializers.ListField(
        source='missing_required_fields',
        child=serializers.CharField(),
        read_only=True,
    )
    fields = TemplateFieldSerializer(many=True, read_only=True)

    class Meta:
        model = CertificateTemplate
        fields = (
            'id',
            'name',
            'image_url',
            'width_px',
            'height_px',
            'is_ready',
            'missing_fields',
            'fields',
            'created_at',
            'updated_at',
        )
        read_only_fields = fields

    def get_image_url(self, obj):
        # Owner-only authenticated endpoint (templates are never public)
        return f"/api/v1/templates/{obj.id}/image/"


class CertificateTemplateUploadSerializer(serializers.Serializer):
    """
    Validates and sanitizes an uploaded certificate template image:
    - Enforces max 10 templates per institution.
    - Verifies real image format (PNG/JPG only) via Pillow Image.verify().
    - Enforces <= 5 MB, width >= 1200 px, and dimensions <= 6000x6000 px.
    - Re-saves via Pillow to strip EXIF/metadata and assigns a UUID filename.
    """
    name = serializers.CharField(max_length=255, required=True, allow_blank=False)
    image_file = serializers.FileField(required=True)

    def validate_name(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError("Template name cannot be blank.")
        return cleaned

    def validate(self, attrs):
        institution = self.context['institution']

        # Limit: max 10 templates per institution
        if CertificateTemplate.objects.filter(institution=institution).count() >= MAX_TEMPLATES_PER_INSTITUTION:
            raise serializers.ValidationError(
                f"Maximum limit of {MAX_TEMPLATES_PER_INSTITUTION} templates per institution reached. "
                "Delete an existing template before uploading a new one."
            )

        uploaded_file = attrs['image_file']
        if uploaded_file.size > MAX_TEMPLATE_FILE_BYTES:
            raise serializers.ValidationError(
                {"image_file": "Template image exceeds the maximum allowed size of 5 MB."}
            )

        raw_bytes = uploaded_file.read()
        if not raw_bytes:
            raise serializers.ValidationError({"image_file": "Uploaded file is empty."})

        # Protect against decompression bombs while verifying with Pillow
        previous_max_pixels = Image.MAX_IMAGE_PIXELS
        Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('error', Image.DecompressionBombWarning)

                # Step 1: Verify real image structure (catches .txt renamed to .png)
                try:
                    verify_img = Image.open(io.BytesIO(raw_bytes))
                    verify_img.verify()
                except (
                    UnidentifiedImageError,
                    Image.DecompressionBombError,
                    Image.DecompressionBombWarning,
                    Exception,
                ) as exc:
                    raise serializers.ValidationError({
                        "image_file": f"Invalid or corrupted image file: {exc}"
                    })

                # Step 2: Re-open to inspect format, dimensions, and re-save without EXIF
                try:
                    img = Image.open(io.BytesIO(raw_bytes))
                    img.load()
                except (Image.DecompressionBombError, Image.DecompressionBombWarning, Exception) as exc:
                    raise serializers.ValidationError({
                        "image_file": f"Image could not be decoded safely: {exc}"
                    })
        finally:
            Image.MAX_IMAGE_PIXELS = previous_max_pixels

        if img.format not in ('PNG', 'JPEG'):
            raise serializers.ValidationError({
                "image_file": "Only PNG and JPG/JPEG images are allowed."
            })

        width_px, height_px = img.size
        if width_px < MIN_IMAGE_WIDTH_PX:
            raise serializers.ValidationError({
                "image_file": (
                    f"Image width must be at least {MIN_IMAGE_WIDTH_PX} px "
                    f"(uploaded image is {width_px}x{height_px} px)."
                )
            })

        if width_px > MAX_IMAGE_DIMENSION_PX or height_px > MAX_IMAGE_DIMENSION_PX:
            raise serializers.ValidationError({
                "image_file": (
                    f"Image dimensions must not exceed {MAX_IMAGE_DIMENSION_PX}x{MAX_IMAGE_DIMENSION_PX} px "
                    f"(uploaded image is {width_px}x{height_px} px)."
                )
            })

        # Step 3: Re-save into a clean buffer to strip all EXIF/metadata
        clean_buffer = io.BytesIO()
        if img.format == 'PNG':
            clean_img = img.convert('RGBA') if img.mode in ('RGBA', 'LA', 'P') else img.convert('RGB')
            clean_img.save(clean_buffer, format='PNG')
            ext = 'png'
        else:
            clean_img = img.convert('RGB')
            clean_img.save(clean_buffer, format='JPEG', quality=95)
            ext = 'jpg'

        # Step 4: Generate a server-made UUID filename (never use user's filename)
        uuid_filename = f"{uuid.uuid4()}.{ext}"
        attrs['clean_image_content'] = ContentFile(clean_buffer.getvalue(), name=uuid_filename)
        attrs['width_px'] = width_px
        attrs['height_px'] = height_px
        return attrs

    def create(self, validated_data):
        institution = self.context['institution']
        return CertificateTemplate.objects.create(
            institution=institution,
            name=validated_data['name'],
            image_file=validated_data['clean_image_content'],
            width_px=validated_data['width_px'],
            height_px=validated_data['height_px'],
        )


class TemplateFieldInputSerializer(serializers.Serializer):
    """
    Validates one placeholder field box in PUT /api/templates/{id}/fields/.
    All coordinates and font sizes are percentages (0-100).
    """
    field_type = serializers.ChoiceField(choices=TemplateFieldType.choices)
    column_name = serializers.CharField(
        max_length=40,
        required=False,
        allow_blank=True,
        allow_null=True,
    )
    x_pct = serializers.FloatField()
    y_pct = serializers.FloatField()
    w_pct = serializers.FloatField()
    h_pct = serializers.FloatField()
    font_size_pct = serializers.FloatField(default=2.5, required=False)
    font_color = serializers.CharField(default='#1a1a1a', required=False)
    alignment = serializers.ChoiceField(
        choices=TextAlignment.choices,
        default=TextAlignment.LEFT,
        required=False,
    )

    def validate_font_size_pct(self, value):
        if value < 0.5 or value > 10.0:
            raise serializers.ValidationError("font_size_pct must be between 0.5 and 10.")
        return value

    def validate_font_color(self, value):
        if not value or not HEX_COLOR_RE.match(value):
            raise serializers.ValidationError("font_color must be a valid 6-digit hex color like #1a1a1a.")
        return value.lower()

    def validate(self, attrs):
        x = attrs['x_pct']
        y = attrs['y_pct']
        w = attrs['w_pct']
        h = attrs['h_pct']

        for name, val in (('x_pct', x), ('y_pct', y), ('w_pct', w), ('h_pct', h)):
            if val < 0 or val > 100:
                raise serializers.ValidationError({name: f"{name} must be between 0 and 100."})

        if w <= 0:
            raise serializers.ValidationError({"w_pct": "w_pct must be greater than 0."})
        if h <= 0:
            raise serializers.ValidationError({"h_pct": "h_pct must be greater than 0."})

        if x + w > 100.0001:
            raise serializers.ValidationError("x_pct + w_pct must not exceed 100.")
        if y + h > 100.0001:
            raise serializers.ValidationError("y_pct + h_pct must not exceed 100.")

        field_type = attrs['field_type']
        col = (attrs.get('column_name') or '').strip()

        if field_type == TemplateFieldType.CUSTOM:
            if not col or not CUSTOM_COLUMN_RE.match(col):
                raise serializers.ValidationError({
                    "column_name": "CUSTOM fields require a column_name (letters, numbers, underscore, max 40 chars)."
                })
            attrs['column_name'] = col
        else:
            attrs['column_name'] = None

        # QR boxes must be square-ish in actual image pixels (0.9 <= width_px/height_px <= 1.1)
        if field_type == TemplateFieldType.QR:
            template = self.context['template']
            px_w = (w / 100.0) * template.width_px
            px_h = (h / 100.0) * template.height_px
            ratio = px_w / px_h if px_h > 0 else 0
            if ratio < 0.9 or ratio > 1.1:
                raise serializers.ValidationError(
                    "QR field must be square-ish in image pixels (width/height ratio between 0.9 and 1.1)."
                )

        return attrs


class TemplateFieldsUpdateSerializer(serializers.Serializer):
    """
    Validates the entire field list for PUT /api/templates/{id}/fields/ before
    any database writes occur.
    """
    fields = TemplateFieldInputSerializer(many=True, allow_empty=True)

    def validate_fields(self, field_list):
        counts = Counter(item['field_type'] for item in field_list)

        for ft, count in counts.items():
            if ft == TemplateFieldType.CUSTOM:
                if count > MAX_CUSTOM_FIELDS:
                    raise serializers.ValidationError(
                        f"A template may have at most {MAX_CUSTOM_FIELDS} CUSTOM fields."
                    )
            elif count > 1:
                raise serializers.ValidationError(
                    f"A template may have at most one {ft} field."
                )

        custom_cols = [
            item['column_name'].lower()
            for item in field_list
            if item['field_type'] == TemplateFieldType.CUSTOM and item.get('column_name')
        ]
        if len(custom_cols) != len(set(custom_cols)):
            raise serializers.ValidationError(
                "Duplicate CUSTOM column_name values are not allowed on the same template."
            )

        return field_list
