from rest_framework.permissions import BasePermission
from apps.accounts.models import UserRole
from apps.institutions.models import InstitutionStatus, IssuerProfile


class IsApprovedIssuer(BasePermission):
    """
    Allows access ONLY to active authenticated users with role=ISSUER whose
    linked institution has status=APPROVED.
    Blocks anonymous (401), non-issuer roles (403), and PENDING/REJECTED/SUSPENDED
    institutions (403).
    """

    message = "Only approved institutions may access certificate templates."

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False
        if user.role != UserRole.ISSUER:
            return False

        issuer_profile = (
            IssuerProfile.objects
            .filter(user=user)
            .select_related('institution')
            .first()
        )
        if not issuer_profile or not issuer_profile.institution:
            return False

        if issuer_profile.institution.status != InstitutionStatus.APPROVED:
            self.message = (
                f"Institution is not approved (status={issuer_profile.institution.status})."
            )
            return False

        # Attach institution to request for convenient access in views
        request.issuer_institution = issuer_profile.institution
        return True
