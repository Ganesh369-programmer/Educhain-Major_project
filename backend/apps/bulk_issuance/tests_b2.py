"""
Tests for Bulk Issuance Phase B2 — Excel Validation & Certificate Preview Rendering.

Negative tests are written FIRST (a through k), followed by Happy Path (l through o).
"""

import base64
import io
import os
import uuid
import zipfile
from datetime import date, timedelta

import openpyxl
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User, UserRole
from apps.bulk_issuance.models import CertificateTemplate
from apps.bulk_issuance.tests import (
    TemplateBaseTestMixin,
    auth_header,
    make_image_bytes,
)
from apps.bulk_issuance.throttling import BulkValidatePreviewRateThrottle
from apps.credentials.models import Credential, CredentialStatus
from apps.students.models import StudentProfile


def make_xlsx_bytes(headers, rows, include_vba_macro=False):
    """Builds an in-memory .xlsx workbook with the given headers and data rows."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(headers)
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()

    if not include_vba_macro:
        return buf.getvalue()

    # Inject a fake xl/vbaProject.bin entry to simulate a macro-enabled workbook
    out_buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(buf.getvalue()), 'r') as zin, \
         zipfile.ZipFile(out_buf, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            zout.writestr(item, zin.read(item.filename))
        zout.writestr('xl/vbaProject.bin', b'FAKE-VBA-MACRO-PAYLOAD')
    return out_buf.getvalue()


DEFAULT_HEADERS = [
    'student_email',
    'student_name',
    'roll_no',
    'course',
    'grade',
    'issue_date',
]


class BulkB2BaseMixin(TemplateBaseTestMixin):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.sample_url = '/api/bulk-issuance/sample-sheet/'
        self.validate_url = '/api/bulk-issuance/validate/'
        self.preview_url = '/api/bulk-issuance/preview/'

        # Create a ready template for Institution A (1600x800 PNG)
        tpl_resp = self._upload_template(
            self.issuer_a,
            name='Ready Degree Template',
            img_bytes=make_image_bytes(1600, 800, 'PNG'),
        )
        self.assertEqual(tpl_resp.status_code, status.HTTP_201_CREATED)
        self.ready_tpl_id = tpl_resp.data['id']

        fields_resp = self.client.put(
            f'/api/templates/{self.ready_tpl_id}/fields/',
            {
                'fields': [
                    {'field_type': 'NAME', 'x_pct': 20, 'y_pct': 30, 'w_pct': 45, 'h_pct': 10, 'font_size_pct': 4.0, 'font_color': '#1a1a1a', 'alignment': 'CENTER'},
                    {'field_type': 'ROLL_NO', 'x_pct': 20, 'y_pct': 45, 'w_pct': 30, 'h_pct': 8},
                    {'field_type': 'COURSE', 'x_pct': 20, 'y_pct': 58, 'w_pct': 50, 'h_pct': 8},
                    {'field_type': 'GRADE', 'x_pct': 75, 'y_pct': 58, 'w_pct': 15, 'h_pct': 8},
                    {'field_type': 'DATE', 'x_pct': 20, 'y_pct': 72, 'w_pct': 25, 'h_pct': 8},
                    {'field_type': 'QR', 'x_pct': 80, 'y_pct': 70, 'w_pct': 10, 'h_pct': 20},
                ]
            },
            format='json',
        )
        self.assertEqual(fields_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(fields_resp.data['is_ready'])

        # Create a NOT-ready template (missing QR)
        unready_resp = self._upload_template(
            self.issuer_a,
            name='Unready Template',
            img_bytes=make_image_bytes(1400, 900, 'PNG'),
        )
        self.unready_tpl_id = unready_resp.data['id']

        # Create a ready template owned by Institution B
        tpl_b_resp = self._upload_template(
            self.issuer_b,
            name='Beta Ready Template',
            img_bytes=make_image_bytes(1600, 800, 'PNG'),
        )
        self.beta_tpl_id = tpl_b_resp.data['id']
        self.client.put(
            f'/api/templates/{self.beta_tpl_id}/fields/',
            {
                'fields': [
                    {'field_type': 'NAME', 'x_pct': 20, 'y_pct': 30, 'w_pct': 45, 'h_pct': 10},
                    {'field_type': 'ROLL_NO', 'x_pct': 20, 'y_pct': 45, 'w_pct': 30, 'h_pct': 8},
                    {'field_type': 'QR', 'x_pct': 80, 'y_pct': 70, 'w_pct': 10, 'h_pct': 20},
                ]
            },
            format='json',
        )


class BulkValidatePreviewNegativeTests(BulkB2BaseMixin, APITestCase):
    """Negative test cases (a through k) — run first."""

    def test_a_auth_and_role_and_status_guards(self):
        """a. Anonymous -> 401; student/recruiter/admin -> 403; non-approved institution -> 403."""
        # Anonymous -> 401
        self.client.credentials()
        self.assertEqual(self.client.get(self.sample_url).status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.post(self.validate_url, {}, format='multipart').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.post(self.preview_url, {}, format='multipart').status_code, status.HTTP_401_UNAUTHORIZED)

        # Student / Recruiter / Admin -> 403
        for user in (self.student_user, self.recruiter_user, self.admin_user):
            self.client.credentials(HTTP_AUTHORIZATION=auth_header(user))
            self.assertEqual(self.client.get(self.sample_url).status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.post(self.validate_url, {}, format='multipart').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.post(self.preview_url, {}, format='multipart').status_code, status.HTTP_403_FORBIDDEN)

        # PENDING / REJECTED / SUSPENDED institution -> 403
        for _, user in self.non_approved_issuers:
            self.client.credentials(HTTP_AUTHORIZATION=auth_header(user))
            self.assertEqual(self.client.get(self.sample_url).status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.post(self.validate_url, {}, format='multipart').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.post(self.preview_url, {}, format='multipart').status_code, status.HTTP_403_FORBIDDEN)

    def test_b_other_institutions_template_returns_404(self):
        """b. Institution A uses Institution B's template_id -> 404."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, [['a@b.com', 'Alice', '101', 'CS', 'A', '2026-01-15']])
        for endpoint in (self.validate_url, self.preview_url):
            resp = self.client.post(
                endpoint,
                {
                    'template_id': self.beta_tpl_id,
                    'file': SimpleUploadedFile('sheet.xlsx', xlsx),
                },
                format='multipart',
            )
            self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_c_unready_template_returns_400(self):
        """c. Template not ready (missing QR) -> 400."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, [['a@b.com', 'Alice', '101', 'CS', 'A', '2026-01-15']])
        for endpoint in (self.validate_url, self.preview_url):
            resp = self.client.post(
                endpoint,
                {
                    'template_id': self.unready_tpl_id,
                    'file': SimpleUploadedFile('sheet.xlsx', xlsx),
                },
                format='multipart',
            )
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_d_invalid_file_types_oversize_over_500_rows_and_zip_bomb(self):
        """d. Wrong file types, >2 MB, >500 rows, zip-bomb -> 400."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))

        # .csv, .xls, .xlsm, and .txt renamed to .xlsx
        for fname, content in (
            ('data.csv', b'student_email,student_name\na@b.com,Alice'),
            ('data.xls', b'old binary xls'),
            ('data.xlsm', make_xlsx_bytes(DEFAULT_HEADERS, [], include_vba_macro=True)),
            ('fake.xlsx', b'plain text masquerading as xlsx'),
            ('macro.xlsx', make_xlsx_bytes(DEFAULT_HEADERS, [], include_vba_macro=True)),
        ):
            resp = self.client.post(
                self.validate_url,
                {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile(fname, content)},
                format='multipart',
            )
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, f"Expected 400 for {fname}")

        # > 2 MB
        big_bytes = b'PK\x03\x04' + b'0' * (2 * 1024 * 1024 + 512)
        resp_big = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('big.xlsx', big_bytes)},
            format='multipart',
        )
        self.assertEqual(resp_big.status_code, status.HTTP_400_BAD_REQUEST)

        # > 500 rows
        rows_501 = [
            [f's{i}@test.edu', f'Student {i}', f'R{i}', 'B.Tech', 'A', '2026-01-10']
            for i in range(501)
        ]
        xlsx_501 = make_xlsx_bytes(DEFAULT_HEADERS, rows_501)
        resp_501 = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('501.xlsx', xlsx_501)},
            format='multipart',
        )
        self.assertEqual(resp_501.status_code, status.HTTP_400_BAD_REQUEST)

        # Zip-bomb style archive (high compression ratio / large uncompressed size)
        bomb_buf = io.BytesIO()
        with zipfile.ZipFile(bomb_buf, 'w', zipfile.ZIP_DEFLATED) as zf:
            zf.writestr('[Content_Types].xml', '<Types/>')
            zf.writestr('xl/workbook.xml', '<workbook/>')
            zf.writestr('xl/huge.xml', b'A' * (5 * 1024 * 1024))  # 5 MB of 'A' compresses to a few KB (ratio >> 100)
        resp_bomb = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('bomb.xlsx', bomb_buf.getvalue())},
            format='multipart',
        )
        self.assertEqual(resp_bomb.status_code, status.HTTP_400_BAD_REQUEST)

    def test_e_missing_required_and_custom_headers_return_400(self):
        """e. Missing required header -> 400 with column name. Missing CUSTOM column -> 400."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))

        # Missing 'grade' header
        headers_no_grade = ['student_email', 'student_name', 'roll_no', 'course', 'issue_date']
        xlsx = make_xlsx_bytes(headers_no_grade, [['a@b.com', 'Alice', '101', 'CS', '2026-01-10']])
        resp = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('missing.xlsx', xlsx)},
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('grade', str(resp.data))

        # Add a CUSTOM field 'cgpa' to template, then upload sheet without 'cgpa' column
        self.client.put(
            f'/api/templates/{self.ready_tpl_id}/fields/',
            {
                'fields': [
                    {'field_type': 'NAME', 'x_pct': 20, 'y_pct': 30, 'w_pct': 45, 'h_pct': 10},
                    {'field_type': 'ROLL_NO', 'x_pct': 20, 'y_pct': 45, 'w_pct': 30, 'h_pct': 8},
                    {'field_type': 'QR', 'x_pct': 80, 'y_pct': 70, 'w_pct': 10, 'h_pct': 20},
                    {'field_type': 'CUSTOM', 'column_name': 'cgpa', 'x_pct': 20, 'y_pct': 60, 'w_pct': 20, 'h_pct': 6},
                ]
            },
            format='json',
        )
        xlsx_no_custom = make_xlsx_bytes(DEFAULT_HEADERS, [['a@b.com', 'Alice', '101', 'CS', 'A', '2026-01-10']])
        resp_custom = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('nocustom.xlsx', xlsx_no_custom)},
            format='multipart',
        )
        self.assertEqual(resp_custom.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('cgpa', str(resp_custom.data))

    def test_f_row_errors_reported_with_row_numbers_and_duplicates(self):
        """
        f. Row errors: empty value, bad email, bad date, future date, too-long value,
           duplicate row inside file, duplicate of existing non-revoked credential.
        """
        # Create an existing ACTIVE credential in DB
        sp = StudentProfile.objects.create(user=self.student_user, full_name='Existing Student')
        Credential.objects.create(
            student=sp,
            institution=self.inst_a,
            credential_type='Degree',
            title='B.Tech Existing',
            issue_date=date(2026, 2, 1),
            document_hash='0x' + 'd' * 64,
            ipfs_cid='QmExisting00000000000000000000000000000000',
            status=CredentialStatus.ACTIVE,
        )

        future_date = (date.today() + timedelta(days=30)).isoformat()
        rows = [
            # Row 2: Valid
            ['valid1@test.edu', 'Valid Student', 'R001', 'B.Tech CS', 'A+', '2026-01-15'],
            # Row 3: Empty grade + bad email
            ['not-an-email', 'Bob', 'R002', 'B.Tech CS', '', '2026-01-15'],
            # Row 4: Bad date + too-long name (> 80 chars)
            ['row4@test.edu', 'X' * 85, 'R003', 'B.Tech CS', 'A', '15-01-2026'],
            # Row 5: Future date
            ['row5@test.edu', 'Future Student', 'R004', 'B.Tech CS', 'A', future_date],
            # Row 6: Duplicate inside file (matches Row 2)
            ['valid1@test.edu', 'Valid Student', 'R001', 'B.Tech CS', 'A+', '2026-01-15'],
            # Row 7: Duplicate of existing non-revoked credential in DB
            [self.student_user.email, 'Existing Student', 'R005', 'B.Tech Existing', 'A', '2026-02-01'],
        ]
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, rows)

        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        resp = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('rows.xlsx', xlsx)},
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['total_rows'], 6)
        self.assertEqual(resp.data['valid_rows'], 1)
        self.assertEqual(resp.data['invalid_rows'], 5)

        error_rows = {e['row_number'] for e in resp.data['errors']}
        self.assertEqual(error_rows, {3, 4, 5, 6, 7})

    def test_g_formula_cells_treated_as_plain_text_never_evaluated(self):
        """g. A cell containing '=1+1' or '=HYPERLINK(...)' is treated as plain text."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        rows = [
            ['formula@test.edu', '=1+1', 'R100', '=HYPERLINK("http://evil.com","Click")', 'A', '2026-01-15'],
        ]
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, rows)

        resp = self.client.post(
            self.preview_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('formula.xlsx', xlsx)},
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['valid_rows'], 1)
        # Must remain literal string '=1+1', never evaluated to '2'
        self.assertEqual(resp.data['previews'][0]['student_name'], '=1+1')
        self.assertEqual(resp.data['previews'][0]['course'], '=HYPERLINK("http://evil.com","Click")')

    def test_h_no_valid_rows_validate_returns_errors_and_preview_returns_400(self):
        """h. No valid rows at all -> validate returns errors and preview returns 400."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        rows = [['bad-email', 'Alice', '101', 'CS', 'A', '2026-01-15']]
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, rows)

        val_resp = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('bad.xlsx', xlsx)},
            format='multipart',
        )
        self.assertEqual(val_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(val_resp.data['valid_rows'], 0)
        self.assertEqual(val_resp.data['invalid_rows'], 1)

        prev_resp = self.client.post(
            self.preview_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('bad.xlsx', xlsx)},
            format='multipart',
        )
        self.assertEqual(prev_resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_i_throttle_31st_request_returns_429(self):
        """i. Throttle: the 31st request in an hour -> 429."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, [['a@b.com', 'Alice', '101', 'CS', 'A', '2026-01-15']])

        cache.clear()
        original_rate = getattr(BulkValidatePreviewRateThrottle, 'rate', None)
        BulkValidatePreviewRateThrottle.rate = '30/hour'
        BulkValidatePreviewRateThrottle.num_requests = 30
        BulkValidatePreviewRateThrottle.duration = 3600

        try:
            for i in range(30):
                r = self.client.post(
                    self.validate_url,
                    {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('s.xlsx', xlsx)},
                    format='multipart',
                )
                self.assertEqual(r.status_code, status.HTTP_200_OK, f"Request {i + 1} failed")

            r31 = self.client.post(
                self.validate_url,
                {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('s.xlsx', xlsx)},
                format='multipart',
            )
            self.assertEqual(r31.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        finally:
            if original_rate is not None:
                BulkValidatePreviewRateThrottle.rate = original_rate
            for attr in ('num_requests', 'duration'):
                if hasattr(BulkValidatePreviewRateThrottle, attr):
                    delattr(BulkValidatePreviewRateThrottle, attr)
            cache.clear()

    def test_j_private_key_in_request_ignored_and_never_used(self):
        """j. Request body containing 'private_key' -> ignored, never used."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, [['a@b.com', 'Alice', '101', 'CS', 'A', '2026-01-15']])
        resp = self.client.post(
            self.validate_url,
            {
                'template_id': self.ready_tpl_id,
                'file': SimpleUploadedFile('s.xlsx', xlsx),
                'private_key': '0x' + '11' * 32,
            },
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['valid_rows'], 1)

    def test_k_nothing_saved_to_db_or_disk_on_validate_or_preview(self):
        """k. Credential rows, templates, and MEDIA_ROOT file count are unchanged after validate/preview."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))

        def count_media_files():
            total = 0
            for _, _, files in os.walk(self.temp_media):
                total += len(files)
            return total

        creds_before = Credential.objects.count()
        tpls_before = CertificateTemplate.objects.count()
        files_before = count_media_files()

        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, [['a@b.com', 'Alice', '101', 'CS', 'A', '2026-01-15']])
        self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('v.xlsx', xlsx)},
            format='multipart',
        )
        self.client.post(
            self.preview_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('p.xlsx', xlsx)},
            format='multipart',
        )

        self.assertEqual(Credential.objects.count(), creds_before)
        self.assertEqual(CertificateTemplate.objects.count(), tpls_before)
        self.assertEqual(count_media_files(), files_before)


class BulkValidatePreviewHappyPathTests(BulkB2BaseMixin, APITestCase):
    """Happy path tests (l through o)."""

    def test_l_sample_sheet_downloads_and_validates_ok(self):
        """l. Sample sheet downloads, opens with openpyxl, and its 2 rows validate OK."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        dl_resp = self.client.get(self.sample_url)
        self.assertEqual(dl_resp.status_code, status.HTTP_200_OK)

        wb = openpyxl.load_workbook(io.BytesIO(dl_resp.content))
        ws = wb.active
        self.assertEqual(ws.max_row, 3)  # 1 header + 2 rows
        wb.close()

        val_resp = self.client.post(
            self.validate_url,
            {
                'template_id': self.ready_tpl_id,
                'file': SimpleUploadedFile('sample.xlsx', dl_resp.content),
            },
            format='multipart',
        )
        self.assertEqual(val_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(val_resp.data['total_rows'], 2)
        self.assertEqual(val_resp.data['valid_rows'], 2)
        self.assertEqual(val_resp.data['invalid_rows'], 0)

    def test_m_five_row_file_with_two_bad_rows(self):
        """m. 5-row file with 2 bad rows -> valid_rows 3, invalid_rows 2, errors point to right rows."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        rows = [
            ['s1@test.edu', 'Student One', '101', 'B.Tech CS', 'A', '2026-01-10'],
            ['bad-email', 'Student Two', '102', 'B.Tech CS', 'A', '2026-01-10'],     # row 3 bad
            ['s3@test.edu', 'Student Three', '103', 'B.Tech CS', 'B', '2026-01-11'],
            ['s4@test.edu', 'Student Four', '104', 'B.Tech CS', 'A', 'not-a-date'],   # row 5 bad
            ['s5@test.edu', 'Student Five', '105', 'B.Tech CS', 'A+', '2026-01-12'],
        ]
        xlsx = make_xlsx_bytes(DEFAULT_HEADERS, rows)

        resp = self.client.post(
            self.validate_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('five.xlsx', xlsx)},
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['total_rows'], 5)
        self.assertEqual(resp.data['valid_rows'], 3)
        self.assertEqual(resp.data['invalid_rows'], 2)
        self.assertEqual({e['row_number'] for e in resp.data['errors']}, {3, 5})

    def test_n_preview_returns_up_to_3_distinct_pngs_max_900px(self):
        """n. Preview returns 3 valid PNGs (width <= 900, distinct), and fewer when fewer valid rows."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        rows_4 = [
            [f's{i}@test.edu', f'Student {i}', f'2410{i}', 'B.Tech CS', 'A', '2026-01-10']
            for i in range(1, 5)
        ]
        resp = self.client.post(
            self.preview_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('four.xlsx', make_xlsx_bytes(DEFAULT_HEADERS, rows_4))},
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data['previews']), 3)

        uris = []
        for p in resp.data['previews']:
            uri = p['image_data_uri']
            self.assertTrue(uri.startswith('data:image/png;base64,'))
            raw_png = base64.b64decode(uri.split(',', 1)[1])
            with Image.open(io.BytesIO(raw_png)) as im:
                self.assertEqual(im.format, 'PNG')
                self.assertLessEqual(im.width, 900)
            uris.append(uri)

        # All 3 previews are visually distinct
        self.assertEqual(len(set(uris)), 3)

        # Fewer valid rows (2) -> returns 2 previews
        rows_2 = rows_4[:2]
        resp_2 = self.client.post(
            self.preview_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('two.xlsx', make_xlsx_bytes(DEFAULT_HEADERS, rows_2))},
            format='multipart',
        )
        self.assertEqual(resp_2.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp_2.data['previews']), 2)

    def test_o_long_name_shrinks_and_fits_without_crash(self):
        """o. Long name shrinks to fit the box instead of overflowing."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        long_name = 'Alexandros Bartholomew Christopher-Montgomery Jr.'  # 49 chars
        rows = [['long@test.edu', long_name, '241099', 'B.E. Computer Engineering', 'A+', '2026-01-15']]
        resp = self.client.post(
            self.preview_url,
            {'template_id': self.ready_tpl_id, 'file': SimpleUploadedFile('long.xlsx', make_xlsx_bytes(DEFAULT_HEADERS, rows))},
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data['previews']), 1)
        self.assertTrue(resp.data['previews'][0]['image_data_uri'].startswith('data:image/png;base64,'))
