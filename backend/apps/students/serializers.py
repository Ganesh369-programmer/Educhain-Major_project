from rest_framework import serializers
from apps.credentials.models import Credential, CredentialStatus
from apps.students.models import StudentProfile


class StudentProfileSerializer(serializers.ModelSerializer):
    """
    Serializer for a student's own profile (GET/PATCH /api/v1/student/profile/).
    Only `public_profile_enabled` is writable so students can opt in/out of
    public recruiter discovery without modifying verified identity attributes.
    """
    id = serializers.UUIDField(read_only=True)

    class Meta:
        model = StudentProfile
        fields = (
            'id',
            'full_name',
            'roll_number',
            'date_of_birth',
            'wallet_address',
            'public_profile_enabled',
            'created_at',
            'updated_at',
        )
        read_only_fields = (
            'id',
            'full_name',
            'roll_number',
            'date_of_birth',
            'wallet_address',
            'created_at',
            'updated_at',
        )


class PublicCredentialSerializer(serializers.ModelSerializer):
    """
    Strict allow-list serializer for public career profiles and recruiter search.
    Exposes ONLY non-sensitive credential metadata needed to identify and verify
    an ACTIVE credential. Never exposes document_hash, ipfs_cid, or tx_hash.
    """
    id = serializers.UUIDField(read_only=True)
    institution_name = serializers.CharField(source='institution.name', read_only=True)
    issuer_trust_tier = serializers.IntegerField(source='institution.trust_tier', read_only=True)

    class Meta:
        model = Credential
        fields = (
            'id',
            'title',
            'credential_type',
            'institution_name',
            'issuer_trust_tier',
            'issue_date',
        )
        read_only_fields = fields


class PublicStudentProfileSerializer(serializers.ModelSerializer):
    """
    Strict allow-list serializer for GET /api/v1/student/profile/public/{student_id}/
    and GET /api/v1/recruiter/candidates/.

    Privacy invariant:
    - Only `id`, `full_name`, and `ACTIVE` credentials are returned.
    - NEVER returns email, phone, date_of_birth, roll_number, wallet_address,
      document_hash, ipfs_cid, or tx_hash.
    """
    id = serializers.UUIDField(read_only=True)
    credentials = serializers.SerializerMethodField()

    class Meta:
        model = StudentProfile
        fields = ('id', 'full_name', 'credentials')
        read_only_fields = fields

    def get_credentials(self, obj):
        # Why REVOKED (and PENDING) credentials are excluded here even though
        # they stay visible on the student's own dashboard:
        # On StudentDashboard, students need to see revoked credentials for audit
        # transparency and due process (to know why and when a degree was voided).
        # On a public career profile, however, only currently valid (ACTIVE)
        # achievements should be showcased to recruiters; REVOKED credentials are
        # omitted from discovery, while direct verification of any credential ID
        # on /verify still returns REVOKED.
        active_qs = (
            obj.credentials
            .filter(status=CredentialStatus.ACTIVE)
            .select_related('institution')
            .order_by('-issue_date', '-created_at')
        )
        return PublicCredentialSerializer(active_qs, many=True).data

