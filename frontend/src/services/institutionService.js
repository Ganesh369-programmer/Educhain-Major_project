import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Institution Service (Phase 3 & 4)
 * =============================================================================
 *
 * Implements endpoints specified in docs/API_SPECIFICATION.md:
 * - POST /api/v1/institutions/register/ (multipart/form-data)
 * - GET  /api/v1/institutions/{id}/
 * - GET  /api/v1/institutions/ (list, scoped by role on backend)
 *
 * Access Rules:
 * - Register: ISSUER role only
 * - Detail: Admin or the institution's own ISSUER users
 * - List: Admin (unrestricted) or ISSUER (scoped strictly to own institution)
 * =============================================================================
 */

export const institutionService = {
  /**
   * Register a new institution with KYC proof document upload.
   * Calls POST /api/v1/institutions/register/
   *
   * @param {FormData|Object} data - Form data containing:
   *   - name (string)
   *   - institution_type (UNIVERSITY|PRIVATE_TRAINING_INSTITUTE|COMPANY|NGO)
   *   - official_website (string, optional)
   *   - official_email_domain (string)
   *   - registration_number (string)
   *   - gst_number (string, optional)
   *   - wallet_address (string, 42-char checksummed Ethereum address)
   *   - proof_document (File)
   * @returns {Promise<{id: string, status: string}>}
   */
  async register(data) {
    let payload = data;

    // Convert plain object to FormData if needed
    if (!(data instanceof FormData)) {
      payload = new FormData();
      Object.entries(data).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          payload.append(key, value);
        }
      });
    }

    const response = await apiClient.post('/institutions/register/', payload, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });

    return response.data;
  },

  /**
   * Fetch institution details by its unique UUID.
   * Calls GET /api/v1/institutions/{id}/
   *
   * @param {string} id - Institution UUID
   * @returns {Promise<Object>} Full institution record incl. status, trust_tier
   */
  async getById(id) {
    const trimmedId = id?.trim();
    const response = await apiClient.get(`/institutions/${trimmedId}/`);
    return response.data;
  },

  /**
   * List institutions with optional filters.
   * Calls GET /api/v1/institutions/
   * Admin sees all; ISSUER sees only their own institution(s) per backend scoping.
   *
   * @param {Object} params - Query parameters (status, institution_type)
   * @returns {Promise<Array|Object>} Array of institutions or paginated response
   */
  async list(params = {}) {
    const response = await apiClient.get('/institutions/', { params });
    return response.data;
  },

  /**
   * Convenience helper to retrieve the logged-in ISSUER's registered institution.
   * Since the backend automatically filters GET /institutions/ to own institutions
   * for ISSUER users, this returns the first matching institution or null if not yet registered.
   *
   * @returns {Promise<Object|null>}
   */
  async getMyInstitution() {
    const data = await this.list();
    const institutions = Array.isArray(data) ? data : (data?.results || []);
    return institutions.length > 0 ? institutions[0] : null;
  },
};

export default institutionService;
