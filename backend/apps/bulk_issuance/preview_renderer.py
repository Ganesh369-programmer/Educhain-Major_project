"""
In-memory Certificate Preview Renderer for Bulk Issuance Phase B2.

Security & Privacy invariants:
- Preview images are rendered strictly in memory and returned as base64 PNG
  data URIs (max 900 px wide) — NEVER saved to disk or database.
- Every preview has a diagonal semi-transparent watermark:
  "PREVIEW - NOT A VALID CERTIFICATE" so it can never be mistaken for a real certificate.
- QR codes contain ONLY `{FRONTEND_BASE_URL}/verify/{sample_uuid}` (no personal data).
"""

import base64
import io
import uuid
from pathlib import Path

import qrcode
from django.conf import settings
from PIL import Image, ImageDraw, ImageFont

FONT_PATH = Path(__file__).resolve().parent / 'fonts' / 'DejaVuSans.ttf'
MAX_PREVIEW_WIDTH_PX = 900
MIN_FONT_SIZE_PX = 10
WATERMARK_TEXT = 'PREVIEW - NOT A VALID CERTIFICATE'


def _load_font(size_px):
    """Loads the bundled DejaVuSans.ttf font at the requested pixel size."""
    return ImageFont.truetype(str(FONT_PATH), max(MIN_FONT_SIZE_PX, int(size_px)))


def _has_unsupported_glyphs(font, text):
    """
    Checks whether `text` contains non-whitespace characters that the font
    cannot render cleanly (empty glyph bounding box).
    """
    for ch in text:
        if ch.isspace():
            continue
        bbox = font.getbbox(ch)
        if not bbox or (bbox[2] - bbox[0] == 0 and bbox[3] - bbox[1] == 0):
            return True
    return False


def _fit_text_to_box(draw, text, initial_font_px, max_width_px):
    """
    Shrinks the font from `initial_font_px` down to `MIN_FONT_SIZE_PX` until
    `text` fits inside `max_width_px`. If still too wide at `MIN_FONT_SIZE_PX`,
    truncates the text with "..." so it never overflows its box.
    Returns (font, fitted_text).
    """
    size_px = max(MIN_FONT_SIZE_PX, int(initial_font_px))
    while size_px >= MIN_FONT_SIZE_PX:
        font = _load_font(size_px)
        bbox = draw.textbbox((0, 0), text, font=font)
        text_w = bbox[2] - bbox[0]
        if text_w <= max_width_px:
            return font, text
        size_px -= 1

    # At minimum font size, truncate with "..." until it fits
    font = _load_font(MIN_FONT_SIZE_PX)
    truncated = text
    while len(truncated) > 1:
        candidate = truncated[:-1] + '...'
        bbox = draw.textbbox((0, 0), candidate, font=font)
        if (bbox[2] - bbox[0]) <= max_width_px:
            return font, candidate
        truncated = truncated[:-1]
    return font, '...'


def _resolve_field_text(field, row_data):
    """Maps a TemplateField to the corresponding value in a validated Excel row."""
    ft = field.field_type
    if ft == 'NAME':
        return row_data['student_name']
    if ft == 'ROLL_NO':
        return row_data['roll_no']
    if ft == 'COURSE':
        return row_data['course']
    if ft == 'GRADE':
        return row_data['grade']
    if ft == 'DATE':
        return row_data['issue_date']
    if ft == 'CUSTOM':
        return row_data.get('custom', {}).get(field.column_name, '')
    return ''


def _apply_diagonal_watermark(base_img):
    """
    Draws a semi-transparent diagonal "PREVIEW - NOT A VALID CERTIFICATE"
    watermark across the image so previews cannot be passed off as issued certificates.
    """
    w, h = base_img.size
    overlay = Image.new('RGBA', (w, h), (255, 255, 255, 0))

    # Create a large rotated layer for the diagonal text
    diag_size = int(max(w, h) * 1.5)
    txt_layer = Image.new('RGBA', (diag_size, diag_size), (255, 255, 255, 0))
    txt_draw = ImageDraw.Draw(txt_layer)

    wm_font_size = max(24, int(h * 0.045))
    wm_font = _load_font(wm_font_size)

    # Draw tiled diagonal watermark lines across the layer
    step_y = max(120, int(h * 0.28))
    for y_pos in range(int(diag_size * 0.15), int(diag_size * 0.9), step_y):
        txt_draw.text(
            (int(diag_size * 0.1), y_pos),
            WATERMARK_TEXT,
            font=wm_font,
            fill=(185, 28, 28, 85),
        )

    rotated = txt_layer.rotate(30, resample=Image.Resampling.BICUBIC)
    crop_x = (rotated.width - w) // 2
    crop_y = (rotated.height - h) // 2
    cropped = rotated.crop((crop_x, crop_y, crop_x + w, crop_y + h))

    overlay = Image.alpha_composite(overlay, cropped)
    return Image.alpha_composite(base_img, overlay)


def render_certificate_previews(template, valid_rows, max_previews=3):
    """
    Renders up to `max_previews` (default 3) watermarked certificate previews in memory.
    Returns a list of dicts:
      [ { "row_number": int, "student_name": str, "course": str, "image_data_uri": str, "warnings": [...] }, ... ]
    """
    fields = list(template.fields.all())
    frontend_base = getattr(settings, 'FRONTEND_BASE_URL', 'http://localhost:5173').rstrip('/')

    with template.image_file.open('rb') as f:
        template_bytes = f.read()

    previews = []
    for row_data in valid_rows[:max_previews]:
        row_warnings = []
        img = Image.open(io.BytesIO(template_bytes)).convert('RGBA')
        img_w, img_h = img.size
        draw = ImageDraw.Draw(img)

        for field in fields:
            box_x = int((field.x_pct / 100.0) * img_w)
            box_y = int((field.y_pct / 100.0) * img_h)
            box_w = max(1, int((field.w_pct / 100.0) * img_w))
            box_h = max(1, int((field.h_pct / 100.0) * img_h))

            if field.field_type == 'QR':
                # QR contains ONLY the public verification URL with a sample UUID
                sample_verify_url = f"{frontend_base}/verify/{uuid.uuid4()}"
                qr = qrcode.QRCode(
                    version=1,
                    error_correction=qrcode.constants.ERROR_CORRECT_M,
                    box_size=8,
                    border=1,
                )
                qr.add_data(sample_verify_url)
                qr.make(fit=True)
                qr_img = qr.make_image(fill_color='black', back_color='white').convert('RGBA')

                side = max(16, min(box_w, box_h))
                qr_img = qr_img.resize((side, side), Image.Resampling.NEAREST)
                paste_x = box_x + (box_w - side) // 2
                paste_y = box_y + (box_h - side) // 2
                img.paste(qr_img, (paste_x, paste_y), qr_img)
                continue

            raw_text = _resolve_field_text(field, row_data)
            if not raw_text:
                continue

            initial_px = max(MIN_FONT_SIZE_PX, int((field.font_size_pct / 100.0) * img_h))
            base_font = _load_font(initial_px)
            if _has_unsupported_glyphs(base_font, raw_text):
                row_warnings.append(
                    f"Row {row_data['row_number']}: Some characters in {field.field_type} cannot be drawn by the preview font."
                )

            font, fitted_text = _fit_text_to_box(draw, raw_text, initial_px, box_w)
            bbox = draw.textbbox((0, 0), fitted_text, font=font)
            text_w = bbox[2] - bbox[0]
            text_h = bbox[3] - bbox[1]

            if field.alignment == 'CENTER':
                text_x = box_x + max(0, (box_w - text_w) // 2)
            elif field.alignment == 'RIGHT':
                text_x = box_x + max(0, box_w - text_w)
            else:
                text_x = box_x

            text_y = box_y + max(0, (box_h - text_h) // 2) - bbox[1]
            draw.text((text_x, text_y), fitted_text, font=font, fill=field.font_color or '#1a1a1a')

        # Apply diagonal preview watermark
        watermarked = _apply_diagonal_watermark(img)

        # Scale down to max 900 px wide
        if watermarked.width > MAX_PREVIEW_WIDTH_PX:
            scale = MAX_PREVIEW_WIDTH_PX / float(watermarked.width)
            new_h = max(1, int(watermarked.height * scale))
            watermarked = watermarked.resize((MAX_PREVIEW_WIDTH_PX, new_h), Image.Resampling.LANCZOS)

        # Encode as PNG data URI in memory
        out_buf = io.BytesIO()
        watermarked.convert('RGB').save(out_buf, format='PNG', optimize=True)
        b64_str = base64.b64encode(out_buf.getvalue()).decode('ascii')

        previews.append({
            "row_number": row_data['row_number'],
            "student_name": row_data['student_name'],
            "course": row_data['course'],
            "image_data_uri": f"data:image/png;base64,{b64_str}",
            "warnings": row_warnings,
        })

    return previews
