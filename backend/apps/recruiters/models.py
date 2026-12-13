import uuid
from django.db import models
from apps.accounts.models import User, UserRole


class RecruiterProfile(models.Model):
    """
    Recruiter profile model — links 1-to-1 with a User (role=RECRUITER).
    Matches docs/DATABASE_SCHEMA.md. Table name: recruiter_profiles.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name='recruiter_profile',
        limit_choices_to={'role': UserRole.RECRUITER},
    )
    company_name = models.CharField(max_length=255)
    company_domain = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'recruiter_profiles'
        verbose_name = 'recruiter profile'
        verbose_name_plural = 'recruiter profiles'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.company_name} ({self.user.email})"
