"""
Management command: seed_unclaimed_demo

Creates 2 DB-only UNCLAIMED demo credentials for `newstudent@educhain.local`
so developers can manually test the Phase B3 email verification + claim flow.

Safety: refuses to run unless `settings.DEBUG` is True.
"""

from datetime import date

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.credentials.claim_service import create_unclaimed_credential
from apps.credentials.models import Credential, CredentialStatus
from apps.credentials.services import compute_document_hash, compute_ipfs_cid
from apps.institutions.models import Institution, InstitutionStatus, InstitutionType


TARGET_EMAIL = "newstudent@educhain.local"

UNCLAIMED_DEMO_ITEMS = [
    {
        "credential_type": "Certificate",
        "title": "Cloud Architecture Foundations",
        "issue_date": date(2026, 7, 10),
        "doc_content": b"DEMO-UNCLAIMED-1: Cloud Architecture Foundations - newstudent@educhain.local",
    },
    {
        "credential_type": "Diploma",
        "title": "Applied Cryptography & Blockchain Systems",
        "issue_date": date(2026, 8, 22),
        "doc_content": b"DEMO-UNCLAIMED-2: Applied Cryptography & Blockchain Systems - newstudent@educhain.local",
    },
]


class Command(BaseCommand):
    help = (
        "Creates 2 DB-only UNCLAIMED demo credentials for newstudent@educhain.local. "
        "Requires DEBUG=True."
    )

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError(
                "Refusing to run seed_unclaimed_demo because settings.DEBUG is False."
            )

        self.stdout.write(
            self.style.WARNING(
                "\n[WARNING] seed_unclaimed_demo creates DB-ONLY demo credentials.\n"
                "          These rows are NOT anchored on the blockchain and are\n"
                "          intended ONLY for testing the email verification & claim flow.\n"
            )
        )

        institution = (
            Institution.objects.filter(status=InstitutionStatus.APPROVED)
            .order_by("created_at")
            .first()
        )
        if institution is None:
            institution, _ = Institution.objects.get_or_create(
                registration_number="DEMO-UNCLAIMED-INST-001",
                defaults={
                    "name": "Demo Unclaimed Test University",
                    "institution_type": InstitutionType.UNIVERSITY,
                    "official_website": "https://demo-unclaimed.edu",
                    "official_email_domain": "demo-unclaimed.edu",
                    "wallet_address": "0x1111111111111111111111111111111111111111",
                    "status": InstitutionStatus.APPROVED,
                    "trust_tier": 1,
                },
            )

        created_count = 0
        for item in UNCLAIMED_DEMO_ITEMS:
            doc_hash = compute_document_hash(item["doc_content"])
            if Credential.objects.filter(document_hash=doc_hash).exists():
                self.stdout.write(
                    self.style.WARNING(f"  [SKIP] Already exists: {item['title']}")
                )
                continue

            cred = create_unclaimed_credential(
                institution=institution,
                student_email=TARGET_EMAIL,
                credential_type=item["credential_type"],
                title=item["title"],
                issue_date=item["issue_date"],
                document_hash=doc_hash,
                ipfs_cid=compute_ipfs_cid(item["doc_content"]),
                status=CredentialStatus.ACTIVE,
                tx_hash="0x" + "ab" * 32,
            )
            created_count += 1
            self.stdout.write(
                self.style.SUCCESS(
                    f"  [OK] Created UNCLAIMED demo credential: {cred.title} (id={cred.id})"
                )
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"\nDone. Created {created_count} unclaimed credential(s) for {TARGET_EMAIL}."
            )
        )
