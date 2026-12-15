"""
In-memory Excel (.xlsx) parsing and validation for Bulk Issuance Phase B2.

Security & Privacy invariants:
- The uploaded .xlsx file is NEVER saved to disk or the database.
- Zip structure is checked before openpyxl opens it (blocks zip bombs, non-zip
  files renamed to .xlsx, and macro-enabled .xlsm / VBA files).
- Read with openpyxl in read_only=True, data_only=False mode; formulas like
  "=1+1" or "=HYPERLINK(...)" are NEVER evaluated and are treated as plain text.
- Student emails and names are NEVER logged to server logs.
"""

import io
import re
import zipfile
from datetime import date, datetime

import openpyxl
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.credentials.models import Credential, CredentialStatus

MAX_EXCEL_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_EXCEL_UNCOMPRESSED_BYTES = 20 * 1024 * 1024  # 20 MB zip-bomb limit
MAX_ZIP_COMPRESSION_RATIO = 100
MAX_DATA_ROWS = 500

REQUIRED_HEADERS = (
    'student_email',
    'student_name',
    'roll_no',
    'course',
    'grade',
    'issue_date',
)

FIELD_MAX_LENGTHS = {
    'student_name': 80,
    'roll_no': 30,
    'course': 120,
    'grade': 20,
    'custom': 80,
}

CONTROL_CHARS_RE = re.compile(r'[\x00-\x1f\x7f]')
DATE_YYYY_MM_DD_RE = re.compile(r'^(\d{4})-(\d{2})-(\d{2})$')


def _normalize_header(raw_header):
    """Normalizes a header string (case-insensitive, spaces/underscores tolerated)."""
    if raw_header is None:
        return ''
    cleaned = CONTROL_CHARS_RE.sub('', str(raw_header)).strip().lower()
    return re.sub(r'[\s_]+', '_', cleaned)


def _clean_cell_text(raw_value):
    """
    Converts any Excel cell value to plain, stripped text with control
    characters removed. Formulas (e.g. '=1+1') stay plain text and are never evaluated.
    """
    if raw_value is None:
        return ''
    if isinstance(raw_value, datetime):
        return raw_value.date().isoformat()
    if isinstance(raw_value, date):
        return raw_value.isoformat()
    text = str(raw_value)
    return CONTROL_CHARS_RE.sub('', text).strip()


def _parse_issue_date(raw_value):
    """
    Parses issue_date from either a real Excel date/datetime cell or a
    YYYY-MM-DD text string. Returns (date_obj, iso_str) or (None, error_msg).
    """
    if raw_value is None or (isinstance(raw_value, str) and not raw_value.strip()):
        return None, 'issue_date is required.'

    if isinstance(raw_value, datetime):
        d = raw_value.date()
    elif isinstance(raw_value, date):
        d = raw_value
    else:
        text = _clean_cell_text(raw_value)
        match = DATE_YYYY_MM_DD_RE.match(text)
        if not match:
            return None, 'issue_date must be a valid date in YYYY-MM-DD format.'
        year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
        try:
            d = date(year, month, day)
        except ValueError:
            return None, 'issue_date is not a valid calendar date.'

    if d > timezone.localdate():
        return None, 'issue_date cannot be in the future.'

    return d, d.isoformat()


def _validate_xlsx_container(uploaded_file):
    """
    Validates file extension, byte size, zip structure, macro absence, and
    uncompressed size before passing bytes to openpyxl.
    Returns raw file bytes.
    """
    filename = (getattr(uploaded_file, 'name', '') or '').lower()
    if not filename.endswith('.xlsx'):
        raise ValidationError({"file": "Only .xlsx Excel files are supported."})

    if uploaded_file.size > MAX_EXCEL_BYTES:
        raise ValidationError({"file": "Excel file exceeds the maximum allowed size of 2 MB."})

    raw_bytes = uploaded_file.read()
    if not raw_bytes:
        raise ValidationError({"file": "Uploaded Excel file is empty."})

    if len(raw_bytes) > MAX_EXCEL_BYTES:
        raise ValidationError({"file": "Excel file exceeds the maximum allowed size of 2 MB."})

    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes), 'r') as zf:
            names = zf.namelist()
            if '[Content_Types].xml' not in names or not any(
                n.lower() == 'xl/workbook.xml' for n in names
            ):
                raise ValidationError({"file": "File is not a valid .xlsx workbook."})

            # Block macro-enabled workbooks (.xlsm / VBA macros)
            for name in names:
                lower_name = name.lower()
                if 'vbaproject.bin' in lower_name or lower_name.endswith('.bin'):
                    raise ValidationError({
                        "file": "Excel files containing macros (.xlsm / VBA) are not allowed."
                    })

            # Zip-bomb protection: check total uncompressed size and compression ratio
            total_uncompressed = 0
            for info in zf.infolist():
                total_uncompressed += info.file_size
                if info.compress_size > 0 and (info.file_size / info.compress_size) > MAX_ZIP_COMPRESSION_RATIO:
                    raise ValidationError({
                        "file": "Excel archive failed safety check (suspicious compression ratio)."
                    })
                if total_uncompressed > MAX_EXCEL_UNCOMPRESSED_BYTES:
                    raise ValidationError({
                        "file": "Excel archive uncompressed size exceeds safety limit."
                    })
    except ValidationError:
        raise
    except zipfile.BadZipFile:
        raise ValidationError({"file": "Invalid .xlsx file (not a valid Excel archive)."})
    except Exception as exc:
        raise ValidationError({"file": f"Could not inspect Excel archive: {exc}"})

    return raw_bytes


def parse_and_validate_excel(uploaded_file, template):
    """
    Parses and validates an uploaded .xlsx file against `template` in memory.

    Returns:
      {
        "total_rows": int,
        "valid_rows": int,
        "invalid_rows": int,
        "errors": [ { "row_number": int, "column": str, "message": str }, ... ],
        "valid_row_dicts": [ { "row_number": int, "student_email": str, ... }, ... ],
      }
    """
    raw_bytes = _validate_xlsx_container(uploaded_file)

    try:
        wb = openpyxl.load_workbook(
            io.BytesIO(raw_bytes),
            read_only=True,
            data_only=False,
        )
    except Exception as exc:
        raise ValidationError({"file": f"Could not open .xlsx workbook: {exc}"})

    try:
        if not wb.worksheets:
            raise ValidationError({"file": "Workbook contains no sheets."})

        # Only the FIRST sheet is read
        ws = wb.worksheets[0]
        rows_iter = ws.iter_rows(values_only=True)

        header_row = next(rows_iter, None)
        if not header_row:
            raise ValidationError({"file": "Excel sheet is empty (missing header row)."})

        # Map normalized header name -> column index (first occurrence wins)
        col_index_map = {}
        for idx, cell_val in enumerate(header_row):
            norm = _normalize_header(cell_val)
            if norm and norm not in col_index_map:
                col_index_map[norm] = idx

        # Check required headers + CUSTOM template field column_names
        custom_columns = [
            f.column_name
            for f in template.fields.all()
            if f.field_type == 'CUSTOM' and f.column_name
        ]
        missing_headers = [h for h in REQUIRED_HEADERS if h not in col_index_map]
        for custom_col in custom_columns:
            if _normalize_header(custom_col) not in col_index_map:
                missing_headers.append(custom_col)

        if missing_headers:
            raise ValidationError({
                "file": f"Missing required column header(s): {', '.join(missing_headers)}"
            })

        # First pass: collect non-empty rows and enforce MAX_DATA_ROWS (500)
        raw_data_rows = []
        for excel_row_num, row_tuple in enumerate(rows_iter, start=2):
            if row_tuple is None or all(
                v is None or (isinstance(v, str) and not v.strip())
                for v in row_tuple
            ):
                continue

            if len(raw_data_rows) >= MAX_DATA_ROWS:
                raise ValidationError({
                    "file": f"Excel file exceeds the maximum allowed limit of {MAX_DATA_ROWS} data rows."
                })
            raw_data_rows.append((excel_row_num, row_tuple))
    finally:
        wb.close()

    # Pre-fetch existing non-revoked credentials for candidate emails to avoid N+1 queries
    email_idx = col_index_map['student_email']
    candidate_emails = {
        _clean_cell_text(r[email_idx]).lower()
        for _, r in raw_data_rows
        if email_idx < len(r) and _clean_cell_text(r[email_idx])
    }
    existing_issued_keys = set()
    if candidate_emails:
        from django.db.models import Q
        email_list = list(candidate_emails)
        existing_qs = (
            Credential.objects
            .filter(
                Q(student__user__email__in=email_list)
                | Q(student_email__in=email_list)
            )
            .exclude(status=CredentialStatus.REVOKED)
            .values_list('student__user__email', 'student_email', 'title', 'issue_date')
        )
        for acct_email, stored_email, ex_title, ex_date in existing_qs:
            if not (ex_title and ex_date):
                continue
            for ex_email in (acct_email, stored_email):
                if ex_email:
                    existing_issued_keys.add(
                        (ex_email.strip().lower(), ex_title.strip().lower(), ex_date.isoformat())
                    )

    errors = []
    valid_row_dicts = []
    seen_in_file = set()
    invalid_row_numbers = set()

    def _get_cell(row_tuple, norm_col):
        idx = col_index_map.get(norm_col)
        if idx is None or idx >= len(row_tuple):
            return None
        return row_tuple[idx]

    for excel_row_num, row_tuple in raw_data_rows:
        row_has_error = False

        def add_err(col_name, msg):
            nonlocal row_has_error
            row_has_error = True
            invalid_row_numbers.add(excel_row_num)
            errors.append({
                "row_number": excel_row_num,
                "column": col_name,
                "message": msg,
            })

        email_val = _clean_cell_text(_get_cell(row_tuple, 'student_email'))
        name_val = _clean_cell_text(_get_cell(row_tuple, 'student_name'))
        roll_val = _clean_cell_text(_get_cell(row_tuple, 'roll_no'))
        course_val = _clean_cell_text(_get_cell(row_tuple, 'course'))
        grade_val = _clean_cell_text(_get_cell(row_tuple, 'grade'))
        raw_date_val = _get_cell(row_tuple, 'issue_date')

        # 1. Required non-empty checks & length limits
        if not email_val:
            add_err('student_email', 'student_email is required.')
        else:
            try:
                validate_email(email_val)
            except DjangoValidationError:
                add_err('student_email', 'Invalid email format.')

        for col_name, val in (
            ('student_name', name_val),
            ('roll_no', roll_val),
            ('course', course_val),
            ('grade', grade_val),
        ):
            if not val:
                add_err(col_name, f'{col_name} is required.')
            elif len(val) > FIELD_MAX_LENGTHS[col_name]:
                add_err(
                    col_name,
                    f'{col_name} exceeds maximum length of {FIELD_MAX_LENGTHS[col_name]} characters.',
                )

        # 2. issue_date check
        parsed_date, date_result = _parse_issue_date(raw_date_val)
        if parsed_date is None:
            add_err('issue_date', date_result)
            issue_date_str = ''
        else:
            issue_date_str = date_result

        # 3. CUSTOM columns check
        custom_values = {}
        for custom_col in custom_columns:
            norm_col = _normalize_header(custom_col)
            c_val = _clean_cell_text(_get_cell(row_tuple, norm_col))
            if len(c_val) > FIELD_MAX_LENGTHS['custom']:
                add_err(
                    custom_col,
                    f'{custom_col} exceeds maximum length of {FIELD_MAX_LENGTHS["custom"]} characters.',
                )
            custom_values[custom_col] = c_val

        # 4. Duplicate checks (inside file + already issued non-revoked credential)
        if email_val and course_val and issue_date_str:
            dedup_key = (email_val.lower(), course_val.lower(), issue_date_str)
            if dedup_key in seen_in_file:
                add_err(
                    'student_email',
                    'Duplicate row inside Excel file (same student_email, course, and issue_date).',
                )
            else:
                seen_in_file.add(dedup_key)

            if dedup_key in existing_issued_keys:
                add_err(
                    'course',
                    'An active or pending credential already exists for this student, course, and issue_date.',
                )

        if not row_has_error:
            valid_row_dicts.append({
                "row_number": excel_row_num,
                "student_email": email_val.lower(),
                "student_name": name_val,
                "roll_no": roll_val,
                "course": course_val,
                "grade": grade_val,
                "issue_date": issue_date_str,
                "custom": custom_values,
            })

    total_rows = len(raw_data_rows)
    invalid_rows = len(invalid_row_numbers)
    valid_rows = len(valid_row_dicts)

    return {
        "total_rows": total_rows,
        "valid_rows": valid_rows,
        "invalid_rows": invalid_rows,
        "errors": errors,
        "valid_row_dicts": valid_row_dicts,
    }


def generate_sample_xlsx_bytes():
    """
    Generates an in-memory .xlsx sample sheet with the 6 required headers
    and 2 valid example rows.
    """
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Students'

    ws.append(list(REQUIRED_HEADERS))
    ws.append([
        'ravi.patil@example.edu',
        'Ravi Patil',
        '241042001',
        'B.E. Computer Engineering',
        'A+',
        '2026-06-30',
    ])
    ws.append([
        'sneha.kulkarni@example.edu',
        'Sneha Kulkarni',
        '241042002',
        'B.E. Information Technology',
        'A',
        '2026-06-30',
    ])

    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()
