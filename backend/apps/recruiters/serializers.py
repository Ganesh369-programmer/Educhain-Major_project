from rest_framework import serializers
from apps.recruiters.models import RecruiterProfile
from apps.verification.models import VerificationRecord


class RecruiterProfileSerializer(serializers.ModelSerializer):
    """
    Serializer for POST/GET/PATCH /api/v1/recruiter/profile/.
    Links 1-to-1 with the authenticated RECRUITER user.
    """
    id = serializers.UUIDField(read_only=True)
    user = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)

    class Meta:
        model = RecruiterProfile
        fields = (
            'id',
            'user',
            'email',
            'company_name',
            'company_domain',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('id', 'user', 'email', 'created_at', 'updated_at')

    def get_user(self, obj):
        return str(obj.user_id)

    def validate_company_name(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError("Company name is required.")
        return cleaned

    def validate_company_domain(self, value):
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class RecruiterVerificationRecordSerializer(serializers.ModelSerializer):
    """
    Serializes the recruiter's own VerificationRecord history
    (GET /api/v1/recruiter/verifications/).
    Includes non-PII credential metadata for display — never student PII.
    """
    credential_title = serializers.SerializerMethodField()
    credential_type = serializers.SerializerMethodField()
    institution_name = serializers.SerializerMethodField()

    class Meta:
        model = VerificationRecord
        fields = (
            'id',
            'credential',
            'verifier',
            'result',
            'verified_at',
            'ip_address',
            'credential_title',
            'credential_type',
            'institution_name',
        )
        read_only_fields = fields

    def get_credential_title(self, obj):
        return obj.credential.title if obj.credential else None

    def get_credential_type(self, obj):
        return obj.credential.credential_type if obj.credential else None

    def get_institution_name(self, obj):
        if obj.credential and obj.credential.institution:
            return obj.credential.institution.name
        return None

