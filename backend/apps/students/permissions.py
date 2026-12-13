from rest_framework.permissions import BasePermission
from apps.accounts.models import UserRole


class IsStudent(BasePermission):
    """Allows access only to active authenticated users with role=STUDENT."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_active
            and request.user.role == UserRole.STUDENT
        )

