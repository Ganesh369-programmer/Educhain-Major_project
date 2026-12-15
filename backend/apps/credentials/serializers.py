from rest_framework import serializers
from apps.credentials.models import Credential, CredentialStatus, CredentialShare


class CredentialCreateSerializer(serializers.ModelSerializer):
    status = serializers.ChoiceField(
        choices=CredentialStatus.choices,
        required=False,
        default=CredentialStatus.PENDING,
    )

    class Meta:
        model = Credential
        fields = (
            'id',
            'student',
            'institution',
            'credential_type',
            'title',
            'issue_date',
            'document_hash',
            'ipfs_cid',
            'status',
            'tx_hash',
        )
        read_only_fields = ('id',)

    def validate_status(self, value):
        if value not in CredentialStatus.values:
            raise serializers.ValidationError(
                f"status must be one of: {', '.join(CredentialStatus.values)}"
            )
        return value

    def validate_document_hash(self, value):
        if not value or len(value) != 66 or not value.startswith('0x'):
            raise serializers.ValidationError(
                "document_hash must be a 66-character 0x-prefixed SHA-256 hex string."
            )
        return value

    def validate(self, attrs):
        document_hash = attrs.get('document_hash')
        if document_hash and Credential.objects.filter(
            document_hash__iexact=document_hash
        ).exists():
            raise serializers.ValidationError(
                {"document_hash": "A credential with this document hash already exists."}
            )
        return attrs

    def to_representation(self, instance):
        return {
            'id': str(instance.id),
            'status': instance.status,
        }


class CredentialIssueRequestSerializer(serializers.Serializer):
    """
    Validates payload for POST /credentials/issue/.
    Accepts student_email or student_id/student, and credential metadata.
    Signing key is retrieved securely and decrypted in-memory from the institution profile.
    """
    student_email = serializers.EmailField(required=False, allow_blank=True)
    student_id = serializers.UUIDField(required=False)
    student = serializers.UUIDField(required=False)
    credential_type = serializers.CharField(max_length=100)
    title = serializers.CharField(max_length=255)
    issue_date = serializers.DateField()

    def validate(self, attrs):
        if not attrs.get('student_email') and not attrs.get('student_id') and not attrs.get('student'):
            raise serializers.ValidationError(
                "Either 'student_email' or 'student_id' must be provided."
            )
        return attrs


class BatchIssueRequestSerializer(serializers.Serializer):
    """
    Validates payload for POST /credentials/issue-batch/.
    Accepts CSV file containing batch metadata.
    """
    csv_file = serializers.FileField(required=True)


class RevokeCredentialSerializer(serializers.Serializer):
    """
    Validates payload for POST /credentials/{id}/revoke/.
    Requires a non-empty revocation reason.
    """
    reason = serializers.CharField(
        required=True,
        allow_blank=False,
        error_messages={
            'required': 'Revocation reason is required.',
            'blank': 'Revocation reason cannot be blank.',
        }
    )

    def validate_reason(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Revocation reason cannot be empty.")
        return cleaned


class CredentialSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    student = serializers.SerializerMethodField()
    student_name = serializers.SerializerMethodField()
    student_email = serializers.SerializerMethodField()
    institution = serializers.SerializerMethodField()
    institution_name = serializers.CharField(source='institution.name', read_only=True)
    institution_trust_tier = serializers.IntegerField(source='institution.trust_tier', read_only=True)
    status = serializers.CharField(read_only=True)
    claim_status = serializers.CharField(read_only=True)
    claimed_at = serializers.DateTimeField(read_only=True)

    class Meta:
        model = Credential
        fields = (
            'id',
            'student',
            'student_name',
            'student_email',
            'claim_status',
            'claimed_at',
            'institution',
            'institution_name',
            'institution_trust_tier',
            'credential_type',
            'title',
            'issue_date',
            'document_hash',
            'ipfs_cid',
            'status',
            'tx_hash',
            'revoked_at',
            'revocation_reason',
            'created_at',
            'updated_at',
        )
        read_only_fields = fields

    def get_student(self, obj):
        return str(obj.student_id) if obj.student_id else None

    def get_student_name(self, obj):
        # Unclaimed credentials have student=None until claimed by the student.
        return obj.student.full_name if obj.student_id else None

    def get_student_email(self, obj):
        # Prefer the linked student's email if claimed; fall back to stored student_email for unclaimed rows.
        if obj.student_id and obj.student.user_id:
            return obj.student.user.email
        return obj.student_email or None

    def get_institution(self, obj):
        return str(obj.institution_id)


class CredentialShareSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    credential = serializers.SerializerMethodField()

    class Meta:
        model = CredentialShare
        fields = (
            'id',
            'credential',
            'share_token',
            'visible_fields',
            'expires_at',
            'created_at',
        )
        read_only_fields = fields

    def get_credential(self, obj):
        return str(obj.credential_id)
