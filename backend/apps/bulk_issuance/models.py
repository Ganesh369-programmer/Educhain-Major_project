import uuid
from django.db import models
from apps.institutions.models import Institution


class CertificateTemplate(models.Model):
    """
    Stores a single certificate background image uploaded by an approved institution.
    Each template belongs strictly to one institution and is never public.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    institution = models.ForeignKey(
        Institution,
        on_delete=models.CASCADE,
        related_name='certificate_templates',
    )
    name = models.CharField(max_length=255)
    image_file = models.FileField(upload_to='certificate_templates/')
    width_px = models.PositiveIntegerField()
    height_px = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'certificate_templates'
        verbose_name = 'certificate template'
        verbose_name_plural = 'certificate templates'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.institution.name})"

    @property
    def missing_required_fields(self):
        """
        A template is ready for bulk issuance only when it has NAME, ROLL_NO, and QR fields.
        Returns a list of any missing required field types.
        """
        existing_types = set(self.fields.values_list('field_type', flat=True))
        required = ['NAME', 'ROLL_NO', 'QR']
        return [ft for ft in required if ft not in existing_types]

    @property
    def is_ready(self):
        """True when all required fields (NAME, ROLL_NO, QR) are placed on the template."""
        return len(self.missing_required_fields) == 0


class TemplateFieldType(models.TextChoices):
    NAME = 'NAME', 'Student Name'
    ROLL_NO = 'ROLL_NO', 'Roll Number'
    COURSE = 'COURSE', 'Course'
    GRADE = 'GRADE', 'Grade'
    DATE = 'DATE', 'Issue Date'
    QR = 'QR', 'QR Code'
    CUSTOM = 'CUSTOM', 'Custom Column'


class TextAlignment(models.TextChoices):
    LEFT = 'LEFT', 'Left'
    CENTER = 'CENTER', 'Center'
    RIGHT = 'RIGHT', 'Right'


class TemplateField(models.Model):
    """
    Stores one draggable/resizable placeholder box on a CertificateTemplate.
    Coordinates (x_pct, y_pct, w_pct, h_pct) and font_size_pct are saved as
    percentages (0-100) of the template image dimensions so they scale cleanly
    across any screen size or output resolution.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(
        CertificateTemplate,
        on_delete=models.CASCADE,
        related_name='fields',
    )
    field_type = models.CharField(
        max_length=20,
        choices=TemplateFieldType.choices,
    )
    column_name = models.CharField(max_length=40, blank=True, null=True)
    x_pct = models.FloatField()
    y_pct = models.FloatField()
    w_pct = models.FloatField()
    h_pct = models.FloatField()
    font_size_pct = models.FloatField(default=2.5)
    font_color = models.CharField(max_length=7, default='#1a1a1a')
    alignment = models.CharField(
        max_length=10,
        choices=TextAlignment.choices,
        default=TextAlignment.LEFT,
    )

    class Meta:
        db_table = 'template_fields'
        verbose_name = 'template field'
        verbose_name_plural = 'template fields'
        ordering = ['field_type', 'id']

    def __str__(self):
        label = f"{self.field_type}:{self.column_name}" if self.column_name else self.field_type
        return f"{label} on {self.template.name}"
