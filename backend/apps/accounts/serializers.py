from django.contrib.auth.password_validation import validate_password
from rest_framework import exceptions, serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from apps.accounts.models import User, UserRole


class UserRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=True, min_length=8)
    role = serializers.ChoiceField(choices=UserRole.choices, required=True)

    class Meta:
        model = User
        fields = ('id', 'email', 'password', 'role', 'phone_number')
        read_only_fields = ('id',)

    def validate_email(self, value):
        normalized = value.lower().strip()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return normalized

    def validate_role(self, value):
        if value == UserRole.ADMIN:
            raise serializers.ValidationError("Admin accounts cannot be self-registered.")
        if value not in (UserRole.STUDENT, UserRole.ISSUER, UserRole.RECRUITER):
            raise serializers.ValidationError(f"Invalid role: {value}")
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        password = validated_data.pop('password')
        user = User.objects.create_user(
            password=password,
            **validated_data
        )
        return user

    def to_representation(self, instance):
        return {
            'id': str(instance.id),
            'email': instance.email,
            'role': instance.role,
        }


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    """
    Custom login serializer that adds role and user_id claims to JWT tokens
    and returns { access, refresh, role } per API_SPECIFICATION.md.
    Provides condition-specific error messages on authentication failure.
    """
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        # Custom claims
        token['user_id'] = str(user.id)
        token['role'] = user.role
        return token

    def validate(self, attrs):
        email = attrs.get('email') or attrs.get(self.username_field)
        password = attrs.get('password')

        if email and password:
            normalized_email = email.lower().strip()
            user = User.objects.filter(email__iexact=normalized_email).first()
            if not user:
                raise exceptions.AuthenticationFailed(
                    "No account found with this email address.",
                    code="user_not_found"
                )
            if not user.is_active:
                raise exceptions.AuthenticationFailed(
                    "This account is inactive. Please contact an administrator.",
                    code="account_inactive"
                )
            if not user.check_password(password):
                raise exceptions.AuthenticationFailed(
                    "Incorrect password. Please check your password and try again.",
                    code="incorrect_password"
                )
            # Use exact registered email for authentication
            attrs[self.username_field] = user.email

        data = super().validate(attrs)
        data['role'] = self.user.role
        return data


class LogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField(required=True)

    def validate(self, attrs):
        self.token = attrs['refresh']
        return attrs

    def save(self, **kwargs):
        try:
            token = RefreshToken(self.token)
            token.blacklist()
        except Exception as exc:
            raise serializers.ValidationError({"refresh": f"Invalid or expired refresh token: {exc}"})


class UserSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    profile = serializers.SerializerMethodField()
    email_verified = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = ('id', 'email', 'role', 'phone_number', 'email_verified', 'is_active', 'created_at', 'profile')
        read_only_fields = ('id', 'role', 'email_verified', 'created_at')

    def get_profile(self, obj):
        # In later phases, links to StudentProfile, IssuerProfile, or RecruiterProfile
        return None


class EmailVerifyCodeSerializer(serializers.Serializer):
    """Validates a 6-digit email verification code submitted by the user."""
    code = serializers.CharField(
        required=True,
        allow_blank=False,
        min_length=6,
        max_length=6,
        error_messages={
            'required': 'Verification code is required.',
            'blank': 'Verification code cannot be blank.',
            'min_length': 'Verification code must be 6 digits.',
            'max_length': 'Verification code must be 6 digits.',
        },
    )

    def validate_code(self, value):
        cleaned = value.strip()
        if not cleaned.isdigit() or len(cleaned) != 6:
            raise serializers.ValidationError("Verification code must be a 6-digit number.")
        return cleaned
