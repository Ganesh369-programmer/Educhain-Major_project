import hashlib
import hmac
import uuid
from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models


class UserRole(models.TextChoices):
    ADMIN = 'ADMIN', 'Admin'
    STUDENT = 'STUDENT', 'Student'
    ISSUER = 'ISSUER', 'Issuer'
    RECRUITER = 'RECRUITER', 'Recruiter'


class UserManager(BaseUserManager):
    """Custom manager for User model where email is the unique identifier."""

    def create_user(self, email, password=None, role=UserRole.STUDENT, **extra_fields):
        if not email:
            raise ValueError('The Email field must be set')
        email = self.normalize_email(email)

        # Validate role
        if role not in UserRole.values:
            raise ValueError(f'Invalid role: {role}')

        extra_fields.setdefault('is_active', True)
        user = self.model(email=email, role=role, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_active', True)
        extra_fields.setdefault('role', UserRole.ADMIN)

        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True.')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True.')

        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    """
    Base authentication and identity record for all roles.
    Matches DATABASE_SCHEMA.md exactly.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True, db_index=True)
    role = models.CharField(
        max_length=20,
        choices=UserRole.choices,
        default=UserRole.STUDENT,
        db_index=True
    )
    phone_number = models.CharField(max_length=20, blank=True, null=True)
    # Tracks whether the user has proven ownership of `email` via a 6-digit code.
    # Defaults to False; automatically resets to False if `email` ever changes.
    email_verified = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    class Meta:
        db_table = 'users'
        verbose_name = 'user'
        verbose_name_plural = 'users'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()

        # If an existing user's email changes, force re-verification before they
        # can claim credentials belonging to the new address.
        if not self._state.adding and self.pk:
            old_email = (
                User.objects.filter(pk=self.pk)
                .values_list('email', flat=True)
                .first()
            )
            if old_email is not None and old_email.strip().lower() != (self.email or ''):
                self.email_verified = False
                update_fields = kwargs.get('update_fields')
                if update_fields is not None and 'email_verified' not in update_fields:
                    kwargs['update_fields'] = list(update_fields) + ['email_verified']

        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.email} ({self.role})"


class EmailVerificationCode(models.Model):
    """
    Stores a one-time 6-digit email verification code as a keyed SHA-256 hash.

    Why hash the code instead of storing it in plaintext:
    If the database or backups are ever leaked, an attacker still cannot read
    active verification codes to hijack accounts or claim unclaimed certificates.
    """
    MAX_ATTEMPTS = 5
    EXPIRY_MINUTES = 10
    RESEND_COOLDOWN_SECONDS = 60
    MAX_CODES_PER_HOUR = 5

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='email_verification_codes',
    )
    code_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveIntegerField(default=0)
    used_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        db_table = 'email_verification_codes'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'created_at']),
        ]

    @staticmethod
    def hash_code(user_id, raw_code: str) -> str:
        """Compute a keyed HMAC-SHA256 digest bound to the user ID and SECRET_KEY."""
        key = str(settings.SECRET_KEY).encode('utf-8')
        msg = f"{user_id}:{raw_code.strip()}".encode('utf-8')
        return hmac.new(key, msg, hashlib.sha256).hexdigest()

    def matches_code(self, raw_code: str) -> bool:
        """
        Compare a user-submitted code against the stored hash using constant-time
        comparison (`hmac.compare_digest`) so response timing cannot leak digits.
        """
        candidate_hash = self.hash_code(self.user_id, raw_code)
        return hmac.compare_digest(self.code_hash, candidate_hash)

    def __str__(self):
        return f"EmailVerificationCode(user={self.user_id}, expires_at={self.expires_at})"
