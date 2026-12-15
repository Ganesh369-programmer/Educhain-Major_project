"""
Claim service for Phase B3 (Unclaimed Credentials).

Provides:
- `claim_credentials_for_user(user)`: atomically links all UNCLAIMED
  credentials matching the user's verified email to their StudentProfile.
- `get_claimable_count_for_user(user)`: counts UNCLAIMED credentials matching
  the user's verified email.
- `create_unclaimed_credential(...)`: internal helper for creating UNCLAIMED
  credentials in tests and demo seed commands (never exposed as an endpoint).
"""

import logging
import time
from django.db import OperationalError, transaction
from django.utils import timezone

from apps.credentials.models import ClaimStatus, Credential, CredentialStatus
from apps.students.models import StudentProfile

logger = logging.getLogger(__name__)


def get_claimable_count_for_user(user) -> int:
    """Return the number of UNCLAIMED credentials matching `user.email`."""
    normalized_email = (user.email or '').strip().lower()
    if not normalized_email:
        return 0
    return Credential.objects.filter(
        student__isnull=True,
        claim_status=ClaimStatus.UNCLAIMED,
        student_email__iexact=normalized_email,
    ).count()


def claim_credentials_for_user(user) -> int:
    """
    Atomically link every UNCLAIMED credential whose `student_email` matches
    `user.email` (case-insensitive) to `user`'s StudentProfile.

    Why a conditional UPDATE inside transaction.atomic():
    Using `.filter(student__isnull=True, claim_status=UNCLAIMED).update(...)`
    executes a single atomic SQL UPDATE with a WHERE guard. If two parallel
    requests run at the exact same moment, only one UPDATE matches the rows
    and the second matches 0 rows, preventing double-claiming.

    Never alters document_hash, tx_hash, status (e.g. REVOKED stays REVOKED),
    institution, or issue_date.
    """
    normalized_email = (user.email or '').strip().lower()
    if not normalized_email:
        return 0

    profile, _ = StudentProfile.objects.get_or_create(
        user=user,
        defaults={'full_name': normalized_email.split('@')[0]},
    )

    # Retry briefly if SQLite raises a transient table/database lock under
    # concurrent write contention; the conditional WHERE clause guarantees no
    # credential can ever be claimed twice.
    claimed_count = 0
    for attempt in range(5):
        try:
            with transaction.atomic():
                now = timezone.now()
                claimed_count = Credential.objects.filter(
                    student__isnull=True,
                    claim_status=ClaimStatus.UNCLAIMED,
                    student_email__iexact=normalized_email,
                ).update(
                    student=profile,
                    claim_status=ClaimStatus.CLAIMED,
                    claimed_at=now,
                    updated_at=now,
                )
            break
        except OperationalError:
            if attempt == 4:
                raise
            time.sleep(0.05)

    # Log only user ID and count — never log student email addresses.
    logger.info("User %s claimed %d credential(s).", user.id, claimed_count)
    return claimed_count


def create_unclaimed_credential(
    *,
    institution,
    student_email: str,
    credential_type: str,
    title: str,
    issue_date,
    document_hash: str,
    ipfs_cid: str,
    status: str = CredentialStatus.ACTIVE,
    tx_hash: str = None,
    revoked_at=None,
    revocation_reason: str = None,
) -> Credential:
    """
    Internal helper to create an UNCLAIMED Credential row (student=None).
    Not exposed as an HTTP endpoint.
    """
    normalized_email = (student_email or '').strip().lower()
    return Credential.objects.create(
        student=None,
        student_email=normalized_email,
        claim_status=ClaimStatus.UNCLAIMED,
        claimed_at=None,
        institution=institution,
        credential_type=credential_type,
        title=title,
        issue_date=issue_date,
        document_hash=document_hash,
        ipfs_cid=ipfs_cid,
        status=status,
        tx_hash=tx_hash,
        revoked_at=revoked_at,
        revocation_reason=revocation_reason,
    )
