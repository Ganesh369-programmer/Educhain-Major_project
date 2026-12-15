from datetime import timedelta
import logging
import math
import secrets

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.accounts.models import EmailVerificationCode, UserRole
from apps.accounts.serializers import (
    UserRegisterSerializer,
    CustomTokenObtainPairSerializer,
    LogoutSerializer,
    UserSerializer,
    EmailVerifyCodeSerializer,
)

logger = logging.getLogger(__name__)


class RegisterView(generics.CreateAPIView):
    """
    POST /auth/register/
    Registers a new STUDENT, ISSUER, or RECRUITER.
    ADMIN accounts cannot be self-registered.
    """
    permission_classes = [AllowAny]
    serializer_class = UserRegisterSerializer


class LoginView(TokenObtainPairView):
    """
    POST /auth/login/
    Validates email + password, returns { access, refresh, role }.
    """
    permission_classes = [AllowAny]
    serializer_class = CustomTokenObtainPairSerializer


class CustomTokenRefreshView(TokenRefreshView):
    """
    POST /auth/refresh/
    Exchanges a valid refresh token for a new access token.
    """
    permission_classes = [AllowAny]


class LogoutView(APIView):
    """
    POST /auth/logout/
    Blacklists the provided refresh token. Requires authentication.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {"detail": "Successfully logged out.", "code": "LOGGED_OUT"},
            status=status.HTTP_205_RESET_CONTENT
        )


class CurrentUserView(generics.RetrieveUpdateAPIView):
    """
    GET /users/me/
    PATCH /users/me/
    Retrieves or updates the current authenticated user's profile.
    """
    permission_classes = [IsAuthenticated]
    serializer_class = UserSerializer

    def get_object(self):
        return self.request.user


class SendEmailVerificationCodeView(APIView):
    """
    POST /api/auth/email/send-code/
    Sends a 6-digit verification code to the logged-in user's own email.
    Enforces: 1 active code at a time, 60-second cooldown, max 5 codes/hour.
    Never returns the code in the response and never logs the code or email.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        user = request.user
        if user.email_verified:
            return Response(
                {
                    "detail": "Your email address is already verified.",
                    "already_verified": True,
                },
                status=status.HTTP_200_OK,
            )

        now = timezone.now()

        # Enforce 60-second resend cooldown
        latest = EmailVerificationCode.objects.filter(user=user).order_by('-created_at').first()
        if latest is not None:
            elapsed = (now - latest.created_at).total_seconds()
            if elapsed < EmailVerificationCode.RESEND_COOLDOWN_SECONDS:
                retry_after = max(
                    1,
                    math.ceil(EmailVerificationCode.RESEND_COOLDOWN_SECONDS - elapsed),
                )
                return Response(
                    {
                        "detail": f"Please wait {retry_after} seconds before requesting a new code.",
                        "code": "RATE_LIMITED",
                        "retry_after": retry_after,
                    },
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )

        # Enforce max 5 codes per hour per user
        one_hour_ago = now - timedelta(hours=1)
        sent_last_hour = EmailVerificationCode.objects.filter(
            user=user,
            created_at__gte=one_hour_ago,
        ).count()
        if sent_last_hour >= EmailVerificationCode.MAX_CODES_PER_HOUR:
            return Response(
                {
                    "detail": "Too many verification code requests. Please try again in an hour.",
                    "code": "RATE_LIMITED",
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        # Generate a cryptographically random 6-digit code
        raw_code = f"{secrets.randbelow(1_000_000):06d}"

        with transaction.atomic():
            # Invalidate any previously active codes so only one code is active at a time
            EmailVerificationCode.objects.filter(
                user=user,
                used_at__isnull=True,
            ).update(used_at=now)

            EmailVerificationCode.objects.create(
                user=user,
                code_hash=EmailVerificationCode.hash_code(user.id, raw_code),
                expires_at=now + timedelta(minutes=EmailVerificationCode.EXPIRY_MINUTES),
            )

        # Send via Django's configured EMAIL_BACKEND (console backend in dev)
        send_mail(
            subject="Your EduChain email verification code",
            message=(
                f"Your EduChain verification code is: {raw_code}\n\n"
                f"This code expires in {EmailVerificationCode.EXPIRY_MINUTES} minutes. "
                "If you did not request this, you can ignore this email."
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[user.email],
            fail_silently=False,
        )

        # Log only user ID — never log the code or email address.
        logger.info("Sent email verification code for user %s.", user.id)

        return Response(
            {
                "detail": "Verification code sent to your registered email.",
                "cooldown_seconds": EmailVerificationCode.RESEND_COOLDOWN_SECONDS,
            },
            status=status.HTTP_200_OK,
        )


class VerifyEmailCodeView(APIView):
    """
    POST /api/auth/email/verify/
    Verifies a 6-digit code using constant-time comparison.
    On success, sets email_verified=True and automatically claims any
    UNCLAIMED credentials matching the user's email (for STUDENT users).
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        serializer = EmailVerifyCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        submitted_code = serializer.validated_data['code']

        user = request.user
        now = timezone.now()

        record = (
            EmailVerificationCode.objects
            .filter(user=user, used_at__isnull=True)
            .order_by('-created_at')
            .first()
        )
        if record is None:
            return Response(
                {
                    "detail": "No active verification code found. Please request a new code.",
                    "code": "NO_ACTIVE_CODE",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if record.expires_at <= now:
            return Response(
                {
                    "detail": "Verification code has expired. Please request a new code.",
                    "code": "CODE_EXPIRED",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if record.attempts >= EmailVerificationCode.MAX_ATTEMPTS:
            return Response(
                {
                    "detail": "Too many incorrect attempts. This code is locked; please request a new code.",
                    "code": "CODE_LOCKED",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not record.matches_code(submitted_code):
            record.attempts += 1
            record.save(update_fields=['attempts'])
            if record.attempts >= EmailVerificationCode.MAX_ATTEMPTS:
                return Response(
                    {
                        "detail": "Too many incorrect attempts. This code is locked; please request a new code.",
                        "code": "CODE_LOCKED",
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(
                {
                    "detail": "Incorrect verification code. Please check and try again.",
                    "code": "INVALID_CODE",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.credentials.claim_service import claim_credentials_for_user

        with transaction.atomic():
            record.used_at = now
            record.save(update_fields=['used_at'])

            user.email_verified = True
            user.save(update_fields=['email_verified'])

            claimed_count = (
                claim_credentials_for_user(user)
                if user.role == UserRole.STUDENT
                else 0
            )

        return Response(
            {
                "verified": True,
                "claimed_count": claimed_count,
            },
            status=status.HTTP_200_OK,
        )
