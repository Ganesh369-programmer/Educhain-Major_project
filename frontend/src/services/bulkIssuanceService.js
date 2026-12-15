import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Bulk Issuance Service (Phase B2 — Excel Validation & Preview)
 * =============================================================================
 *
 * Calls:
 * - GET  /api/v1/bulk-issuance/sample-sheet/
 * - POST /api/v1/bulk-issuance/validate/
 * - POST /api/v1/bulk-issuance/preview/
 * =============================================================================
 */

export const bulkIssuanceService = {
  /**
   * Downloads the sample .xlsx sheet and triggers a browser file save.
   */
  async downloadSampleSheet() {
    const response = await apiClient.get('/bulk-issuance/sample-sheet/', {
      responseType: 'blob',
    });
    const blobUrl = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'educhain_bulk_sample.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  },

  /**
   * Validates an uploaded .xlsx file in memory against a Ready template.
   * Returns { total_rows, valid_rows, invalid_rows, errors }.
   */
  async validateExcel(templateId, file) {
    const formData = new FormData();
    formData.append('template_id', templateId);
    formData.append('file', file);

    const response = await apiClient.post('/bulk-issuance/validate/', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  /**
   * Validates and renders up to 3 watermarked preview PNGs from the first 3 valid rows.
   * Returns { total_rows, valid_rows, invalid_rows, errors, warnings, previews }.
   */
  async previewCertificates(templateId, file) {
    const formData = new FormData();
    formData.append('template_id', templateId);
    formData.append('file', file);

    const response = await apiClient.post('/bulk-issuance/preview/', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },
};

export default bulkIssuanceService;
