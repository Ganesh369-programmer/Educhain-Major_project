"""
Tests for Bulk Issuance Phase B1 — Certificate Template Upload & Field Editor.

Negative tests are written FIRST (a through n), followed by Happy Path (o through q).
Uses an isolated temporary MEDIA_ROOT so test uploads never pollute local media.
"""

import io
import os
import shutil
import tempfile
import uuid
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User, UserRole
from apps.bulk_issuance.models import CertificateTemplate, TemplateField
from apps.institutions.models import (
    Institution,
    InstitutionStatus,
    InstitutionType,
    IssuerProfile,
)


def auth_header(user):
    refresh = RefreshToken.for_user(user)
    return f'Bearer {refresh.access_token}'


def make_image_bytes(width=1400, height=1000, fmt='PNG', add_exif=False):
    """Creates a real PNG or JPEG image in memory using Pillow."""
    img = Image.new('RGB', (width, height), color=(240, 244, 248))
    buf = io.BytesIO()
    if fmt == 'JPEG' and add_exif:
        exif = img.getexif()
        exif[0x010E] = 'SecretCameraEXIFMetadata'  # ImageDescription tag
        img.save(buf, format='JPEG', exif=exif.tobytes())
    else:
        img.save(buf, format=fmt)
    return buf.getvalue()


class TemplateBaseTestMixin:
    def setUp(self):
        super().setUp()
        self.temp_media = tempfile.mkdtemp(prefix='educhain_b1_test_')
        self._media_override = override_settings(MEDIA_ROOT=self.temp_media)
        self._media_override.enable()

        # Users
        self.student_user = User.objects.create_user(
            email='b1_student@educhain.local', password='Password123!', role=UserRole.STUDENT
        )
        self.recruiter_user = User.objects.create_user(
            email='b1_recruiter@company.com', password='Password123!', role=UserRole.RECRUITER
        )
        self.admin_user = User.objects.create_superuser(
            email='b1_admin@educhain.local', password='Password123!'
        )

        # Approved Institution A + Issuer A
        self.inst_a = Institution.objects.create(
            name='Institution Alpha',
            institution_type=InstitutionType.UNIVERSITY,
            official_email_domain='alpha.edu',
            registration_number='REG-ALPHA-01',
            proof_document='alpha/proof.pdf',
            wallet_address='0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1',
            status=InstitutionStatus.APPROVED,
            trust_tier=1,
        )
        self.issuer_a = User.objects.create_user(
            email='issuer_a@alpha.edu', password='Password123!', role=UserRole.ISSUER
        )
        IssuerProfile.objects.create(user=self.issuer_a, institution=self.inst_a, is_primary_contact=True)

        # Approved Institution B + Issuer B
        self.inst_b = Institution.objects.create(
            name='Institution Beta',
            institution_type=InstitutionType.UNIVERSITY,
            official_email_domain='beta.edu',
            registration_number='REG-BETA-02',
            proof_document='beta/proof.pdf',
            wallet_address='0xFFcf8FDEE72ac11b5c542428B35EEF5769C409f0',
            status=InstitutionStatus.APPROVED,
            trust_tier=1,
        )
        self.issuer_b = User.objects.create_user(
            email='issuer_b@beta.edu', password='Password123!', role=UserRole.ISSUER
        )
        IssuerProfile.objects.create(user=self.issuer_b, institution=self.inst_b, is_primary_contact=True)

        # Non-approved institutions (PENDING, REJECTED, SUSPENDED)
        self.non_approved_issuers = []
        for idx, st in enumerate(('PENDING', 'REJECTED', 'SUSPENDED')):
            inst = Institution.objects.create(
                name=f'Inst {st}',
                institution_type=InstitutionType.COMPANY,
                official_email_domain=f'{st.lower()}.edu',
                registration_number=f'REG-{st}-{idx}',
                proof_document=f'{st.lower()}/proof.pdf',
                wallet_address=f'0x{idx + 1}000000000000000000000000000000000000001',
                status=st,
            )
            u = User.objects.create_user(
                email=f'issuer_{st.lower()}@test.edu', password='Password123!', role=UserRole.ISSUER
            )
            IssuerProfile.objects.create(user=u, institution=inst, is_primary_contact=True)
            self.non_approved_issuers.append((st, u))

    def tearDown(self):
        self._media_override.disable()
        shutil.rmtree(self.temp_media, ignore_errors=True)
        super().tearDown()

    def _upload_template(self, user, name='Main Cert', img_bytes=None, filename='cert.png', content_type='image/png'):
        if img_bytes is None:
            img_bytes = make_image_bytes(1400, 1000, 'PNG')
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(user))
        return self.client.post(
            '/api/templates/',
            {
                'name': name,
                'image_file': SimpleUploadedFile(filename, img_bytes, content_type=content_type),
            },
            format='multipart',
        )


class TemplateNegativeTests(TemplateBaseTestMixin, APITestCase):
    """Negative test cases (a through n) — run first."""

    def test_a_anonymous_returns_401_on_all_endpoints(self):
        """a. Anonymous -> 401 on all endpoints."""
        fake_id = uuid.uuid4()
        endpoints = [
            ('get', '/api/templates/'),
            ('post', '/api/templates/'),
            ('get', f'/api/templates/{fake_id}/'),
            ('put', f'/api/templates/{fake_id}/fields/'),
            ('delete', f'/api/templates/{fake_id}/'),
            ('get', f'/api/templates/{fake_id}/image/'),
        ]
        for method, url in endpoints:
            resp = getattr(self.client, method)(url, {}, format='json')
            self.assertEqual(
                resp.status_code,
                status.HTTP_401_UNAUTHORIZED,
                f"Expected 401 for anonymous {method.upper()} {url}, got {resp.status_code}",
            )

    def test_b_non_issuer_roles_return_403(self):
        """b. Student / recruiter / admin user -> 403."""
        fake_id = uuid.uuid4()
        for user in (self.student_user, self.recruiter_user, self.admin_user):
            self.client.credentials(HTTP_AUTHORIZATION=auth_header(user))
            self.assertEqual(self.client.get('/api/templates/').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.post('/api/templates/', {}, format='multipart').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.get(f'/api/templates/{fake_id}/').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.put(f'/api/templates/{fake_id}/fields/', {}, format='json').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.delete(f'/api/templates/{fake_id}/').status_code, status.HTTP_403_FORBIDDEN)

    def test_c_non_approved_institutions_return_403(self):
        """c. Institution PENDING, REJECTED, SUSPENDED -> 403."""
        for inst_status, user in self.non_approved_issuers:
            self.client.credentials(HTTP_AUTHORIZATION=auth_header(user))
            resp = self.client.get('/api/templates/')
            self.assertEqual(
                resp.status_code,
                status.HTTP_403_FORBIDDEN,
                f"Expected 403 for {inst_status} institution, got {resp.status_code}",
            )
            post_resp = self._upload_template(user, name=f'Blocked {inst_status}')
            self.assertEqual(post_resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_d_cross_institution_access_returns_404(self):
        """d. Institution A requests, edits or deletes Institution B's template -> 404."""
        create_resp = self._upload_template(self.issuer_b, name='Beta Template')
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        beta_id = create_resp.data['id']

        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        self.assertEqual(self.client.get(f'/api/templates/{beta_id}/').status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.get(f'/api/templates/{beta_id}/image/').status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(
            self.client.put(f'/api/templates/{beta_id}/fields/', {'fields': []}, format='json').status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(self.client.delete(f'/api/templates/{beta_id}/').status_code, status.HTTP_404_NOT_FOUND)

    def test_e_txt_renamed_to_png_returns_400(self):
        """e. Upload a .txt renamed to .png -> 400."""
        resp = self._upload_template(
            self.issuer_a,
            name='Fake PNG',
            img_bytes=b'This is plain text pretending to be a PNG image!',
            filename='malicious.png',
            content_type='image/png',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(CertificateTemplate.objects.count(), 0)

    def test_f_file_larger_than_5mb_returns_400(self):
        """f. Upload a file bigger than 5 MB -> 400."""
        oversized_bytes = b'\x89PNG\r\n\x1a\n' + b'0' * (5 * 1024 * 1024 + 1024)
        resp = self._upload_template(
            self.issuer_a,
            name='Too Big',
            img_bytes=oversized_bytes,
            filename='huge.png',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(CertificateTemplate.objects.count(), 0)

    def test_g_image_narrower_than_1200px_returns_400(self):
        """g. Upload an image narrower than 1200 px -> 400."""
        narrow_bytes = make_image_bytes(width=1199, height=900, fmt='PNG')
        resp = self._upload_template(self.issuer_a, name='Too Narrow', img_bytes=narrow_bytes)
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(CertificateTemplate.objects.count(), 0)

    def test_h_oversized_pixel_image_returns_400(self):
        """h. Upload an oversized-pixel image (>6000x6000 / decompression bomb) -> 400."""
        # Create a small dummy PNG and mock Image.size to (6500, 6500) so test runs fast
        small_bytes = make_image_bytes(1400, 1000, 'PNG')
        with patch.object(Image.Image, 'size', new_callable=lambda: property(lambda self: (6500, 6500))):
            resp = self._upload_template(self.issuer_a, name='Bomb Image', img_bytes=small_bytes)
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertEqual(CertificateTemplate.objects.count(), 0)

    def test_i_out_of_bounds_field_positions_return_400(self):
        """i. Field with x_pct = 120, negative values, or x + w > 100 -> 400."""
        tpl_id = self._upload_template(self.issuer_a).data['id']
        url = f'/api/templates/{tpl_id}/fields/'

        bad_cases = [
            {'field_type': 'NAME', 'x_pct': 120, 'y_pct': 10, 'w_pct': 10, 'h_pct': 5},
            {'field_type': 'NAME', 'x_pct': -5, 'y_pct': 10, 'w_pct': 20, 'h_pct': 5},
            {'field_type': 'NAME', 'x_pct': 85, 'y_pct': 10, 'w_pct': 20, 'h_pct': 5},  # x+w=105 > 100
            {'field_type': 'NAME', 'x_pct': 10, 'y_pct': 90, 'w_pct': 20, 'h_pct': 15},  # y+h=105 > 100
        ]
        for bad_field in bad_cases:
            resp = self.client.put(url, {'fields': [bad_field]}, format='json')
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_j_duplicate_name_non_square_qr_and_custom_without_column_return_400(self):
        """j. Two NAME fields -> 400. QR that is not square -> 400. CUSTOM without column_name -> 400."""
        tpl_id = self._upload_template(self.issuer_a, img_bytes=make_image_bytes(2000, 1000, 'PNG')).data['id']
        url = f'/api/templates/{tpl_id}/fields/'

        # Two NAME fields
        resp_dup = self.client.put(
            url,
            {
                'fields': [
                    {'field_type': 'NAME', 'x_pct': 10, 'y_pct': 10, 'w_pct': 30, 'h_pct': 8},
                    {'field_type': 'NAME', 'x_pct': 10, 'y_pct': 25, 'w_pct': 30, 'h_pct': 8},
                ]
            },
            format='json',
        )
        self.assertEqual(resp_dup.status_code, status.HTTP_400_BAD_REQUEST)

        # Non-square QR in pixels (on 2000x1000 image, w_pct=10 h_pct=10 => 200x100 px, ratio=2.0 -> invalid)
        resp_qr = self.client.put(
            url,
            {
                'fields': [
                    {'field_type': 'QR', 'x_pct': 80, 'y_pct': 70, 'w_pct': 10, 'h_pct': 10},
                ]
            },
            format='json',
        )
        self.assertEqual(resp_qr.status_code, status.HTTP_400_BAD_REQUEST)

        # CUSTOM without column_name
        resp_custom = self.client.put(
            url,
            {
                'fields': [
                    {'field_type': 'CUSTOM', 'x_pct': 10, 'y_pct': 50, 'w_pct': 20, 'h_pct': 6},
                ]
            },
            format='json',
        )
        self.assertEqual(resp_custom.status_code, status.HTTP_400_BAD_REQUEST)

    def test_k_invalid_hex_color_alignment_font_size_return_400(self):
        """k. Invalid hex colour / alignment / font size -> 400."""
        tpl_id = self._upload_template(self.issuer_a).data['id']
        url = f'/api/templates/{tpl_id}/fields/'

        base = {'field_type': 'NAME', 'x_pct': 10, 'y_pct': 10, 'w_pct': 30, 'h_pct': 8}

        for override in (
            {'font_color': 'red'},
            {'font_color': '#12345'},
            {'alignment': 'JUSTIFY'},
            {'font_size_pct': 0.2},
            {'font_size_pct': 15.0},
        ):
            payload = {**base, **override}
            resp = self.client.put(url, {'fields': [payload]}, format='json')
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, f"Expected 400 for {override}")

    def test_l_bad_field_in_list_rolls_back_all_changes(self):
        """l. A bad field in the list -> NOTHING is saved (transaction rollback test)."""
        tpl_id = self._upload_template(self.issuer_a).data['id']
        url = f'/api/templates/{tpl_id}/fields/'

        # First save a valid field
        valid_field = {'field_type': 'NAME', 'x_pct': 10, 'y_pct': 10, 'w_pct': 30, 'h_pct': 8}
        ok_resp = self.client.put(url, {'fields': [valid_field]}, format='json')
        self.assertEqual(ok_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(TemplateField.objects.filter(template_id=tpl_id).count(), 1)

        # Now send a list with 1 valid + 1 bad field -> 400 and original field remains intact
        bad_list = [
            {'field_type': 'ROLL_NO', 'x_pct': 10, 'y_pct': 20, 'w_pct': 20, 'h_pct': 6},
            {'field_type': 'COURSE', 'x_pct': 10, 'y_pct': 30, 'w_pct': 95, 'h_pct': 6},  # x+w = 105
        ]
        bad_resp = self.client.put(url, {'fields': bad_list}, format='json')
        self.assertEqual(bad_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Original NAME field is still there; ROLL_NO was NOT saved
        saved_types = list(TemplateField.objects.filter(template_id=tpl_id).values_list('field_type', flat=True))
        self.assertEqual(saved_types, ['NAME'])

        # Also simulate an unexpected DB error inside bulk_create after delete() -> atomic rollback preserves NAME
        with patch('apps.bulk_issuance.views.TemplateField.objects.bulk_create', side_effect=RuntimeError("DB crash")):
            with self.assertRaises(RuntimeError):
                self.client.put(
                    url,
                    {'fields': [{'field_type': 'ROLL_NO', 'x_pct': 10, 'y_pct': 20, 'w_pct': 20, 'h_pct': 6}]},
                    format='json',
                )
        saved_after_crash = list(TemplateField.objects.filter(template_id=tpl_id).values_list('field_type', flat=True))
        self.assertEqual(saved_after_crash, ['NAME'])

    def test_m_eleventh_template_returns_400(self):
        """m. 11th template -> 400."""
        img = make_image_bytes(1200, 800, 'PNG')
        for i in range(10):
            resp = self._upload_template(self.issuer_a, name=f'Template {i + 1}', img_bytes=img)
            self.assertEqual(resp.status_code, status.HTTP_201_CREATED)

        resp_11 = self._upload_template(self.issuer_a, name='Template 11', img_bytes=img)
        self.assertEqual(resp_11.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(CertificateTemplate.objects.filter(institution=self.inst_a).count(), 10)

    def test_n_private_key_in_request_body_rejected_and_never_stored(self):
        """n. Request body containing 'private_key' -> rejected, never stored."""
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        resp = self.client.post(
            '/api/templates/',
            {
                'name': 'Key Injection Attempt',
                'image_file': SimpleUploadedFile('cert.png', make_image_bytes(), content_type='image/png'),
                'private_key': '0xdeadbeef' * 8,
            },
            format='multipart',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(CertificateTemplate.objects.count(), 0)


class TemplateHappyPathTests(TemplateBaseTestMixin, APITestCase):
    """Happy path test cases (o through q)."""

    def test_o_upload_valid_image_stores_dimensions_uuid_filename_and_strips_exif(self):
        """o. Upload valid PNG/JPEG -> 201, width/height stored, file name is a UUID, EXIF removed."""
        jpeg_with_exif = make_image_bytes(1600, 1200, fmt='JPEG', add_exif=True)
        resp = self._upload_template(
            self.issuer_a,
            name='Official Degree 2026',
            img_bytes=jpeg_with_exif,
            filename='my_secret_local_name.jpg',
            content_type='image/jpeg',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data['width_px'], 1600)
        self.assertEqual(resp.data['height_px'], 1200)
        self.assertFalse(resp.data['is_ready'])

        tpl = CertificateTemplate.objects.get(pk=resp.data['id'])
        stored_basename = os.path.basename(tpl.image_file.name)
        self.assertNotIn('my_secret_local_name', stored_basename)
        uuid_part, ext = os.path.splitext(stored_basename)
        uuid.UUID(uuid_part)  # Raises ValueError if not a valid UUID
        self.assertEqual(ext, '.jpg')

        # Verify EXIF metadata was stripped when re-saved
        with Image.open(tpl.image_file.path) as saved_img:
            exif_data = saved_img.getexif()
            self.assertNotIn(0x010E, exif_data)

    def test_p_save_required_fields_sets_is_ready(self):
        """p. Save NAME, ROLL_NO, QR fields -> is_ready true. Missing one -> is_ready false."""
        # 1600x800 image: for QR to be square in pixels, if w_pct=10 (160px), h_pct=20 (160px) => ratio 1.0
        tpl_id = self._upload_template(
            self.issuer_a,
            name='Degree Template',
            img_bytes=make_image_bytes(1600, 800, 'PNG'),
        ).data['id']
        url = f'/api/templates/{tpl_id}/fields/'

        # Save only NAME + ROLL_NO (missing QR) -> is_ready False
        partial_resp = self.client.put(
            url,
            {
                'fields': [
                    {'field_type': 'NAME', 'x_pct': 20, 'y_pct': 30, 'w_pct': 50, 'h_pct': 10, 'font_color': '#1a1a1a', 'alignment': 'CENTER'},
                    {'field_type': 'ROLL_NO', 'x_pct': 20, 'y_pct': 45, 'w_pct': 30, 'h_pct': 8},
                ]
            },
            format='json',
        )
        self.assertEqual(partial_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(partial_resp.data['is_ready'])
        self.assertEqual(partial_resp.data['missing_fields'], ['QR'])

        # Save NAME + ROLL_NO + square QR + CUSTOM -> is_ready True
        ready_resp = self.client.put(
            url,
            {
                'fields': [
                    {'field_type': 'NAME', 'x_pct': 20, 'y_pct': 30, 'w_pct': 50, 'h_pct': 10},
                    {'field_type': 'ROLL_NO', 'x_pct': 20, 'y_pct': 45, 'w_pct': 30, 'h_pct': 8},
                    {'field_type': 'QR', 'x_pct': 80, 'y_pct': 70, 'w_pct': 10, 'h_pct': 20},
                    {'field_type': 'CUSTOM', 'column_name': 'cgpa', 'x_pct': 20, 'y_pct': 60, 'w_pct': 20, 'h_pct': 6},
                ]
            },
            format='json',
        )
        self.assertEqual(ready_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(ready_resp.data['is_ready'])
        self.assertEqual(ready_resp.data['missing_fields'], [])
        self.assertEqual(len(ready_resp.data['fields']), 4)

    def test_q_list_scoped_to_owner_and_delete_removes_image_file(self):
        """q. List shows only my templates. Delete works and removes the image file."""
        resp_a = self._upload_template(self.issuer_a, name='Alpha Cert')
        self._upload_template(self.issuer_b, name='Beta Cert')

        # Alpha sees only Alpha Cert
        self.client.credentials(HTTP_AUTHORIZATION=auth_header(self.issuer_a))
        list_resp = self.client.get('/api/templates/')
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_resp.data), 1)
        self.assertEqual(list_resp.data[0]['name'], 'Alpha Cert')

        # Owner can fetch image bytes via /api/templates/{id}/image/
        img_resp = self.client.get(f"/api/templates/{resp_a.data['id']}/image/")
        self.assertEqual(img_resp.status_code, status.HTTP_200_OK)
        img_resp.close()

        # Check file exists on disk before delete
        tpl = CertificateTemplate.objects.get(pk=resp_a.data['id'])
        file_path = tpl.image_file.path
        self.assertTrue(os.path.exists(file_path))

        # Delete removes DB row AND image file from disk
        del_resp = self.client.delete(f"/api/templates/{resp_a.data['id']}/")
        self.assertEqual(del_resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(CertificateTemplate.objects.filter(pk=resp_a.data['id']).exists())
        self.assertFalse(os.path.exists(file_path))
