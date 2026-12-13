from django.contrib import admin
from apps.bulk_issuance.models import CertificateTemplate, TemplateField


class TemplateFieldInline(admin.TabularInline):
    model = TemplateField
    extra = 0
    readonly_fields = ('id',)


@admin.register(CertificateTemplate)
class CertificateTemplateAdmin(admin.ModelAdmin):
    list_display = ('name', 'institution', 'width_px', 'height_px', 'created_at')
    search_fields = ('name', 'institution__name')
    readonly_fields = ('id', 'width_px', 'height_px', 'created_at', 'updated_at')
    inlines = [TemplateFieldInline]
