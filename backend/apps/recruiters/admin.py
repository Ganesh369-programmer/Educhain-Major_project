from django.contrib import admin
from apps.recruiters.models import RecruiterProfile


@admin.register(RecruiterProfile)
class RecruiterProfileAdmin(admin.ModelAdmin):
    list_display = ('company_name', 'company_domain', 'user', 'created_at')
    search_fields = ('company_name', 'company_domain', 'user__email')
    ordering = ('-created_at',)
    readonly_fields = ('id', 'created_at', 'updated_at')

