import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Recruiter Service (Phase 13)
 * =============================================================================
 *
 * Implements endpoints specified in docs/API_SPECIFICATION.md:
 * - GET   /api/v1/recruiter/profile/                (get own profile)
 * - POST  /api/v1/recruiter/profile/                (create profile)
 * - PATCH /api/v1/recruiter/profile/                (update profile)
 * - GET   /api/v1/recruiter/candidates/?q=...       (search public profiles)
 * - GET   /api/v1/recruiter/verify/{credentialId}/  (verify & log verifier)
 * - GET   /api/v1/recruiter/verifications/          (own verification history)
 * =============================================================================
 */

export const recruiterService = {
  /**
   * Retrieve the authenticated recruiter's company profile.
   * Returns null if not yet created (404).
   *
   * @returns {Promise<Object|null>}
   */
  async getProfile() {
    try {
      const response = await apiClient.get('/recruiter/profile/');
      return response.data;
    } catch (err) {
      if (err.response?.status === 404 || err.response?.data?.code === 'NOT_FOUND') {
        return null;
      }
      throw err;
    }
  },

  /**
   * Create the authenticated recruiter's company profile.
   * Calls POST /api/v1/recruiter/profile/
   *
   * @param {{ company_name: string, company_domain?: string }} data
   * @returns {Promise<Object>}
   */
  async createProfile(data) {
    const response = await apiClient.post('/recruiter/profile/', data);
    return response.data;
  },

  /**
   * Update the authenticated recruiter's company profile.
   * Calls PATCH /api/v1/recruiter/profile/
   *
   * @param {{ company_name?: string, company_domain?: string }} data
   * @returns {Promise<Object>}
   */
  async updateProfile(data) {
    const response = await apiClient.patch('/recruiter/profile/', data);
    return response.data;
  },

  /**
   * Search public student career profiles by credential title or institution name.
   * Calls GET /api/v1/recruiter/candidates/
   *
   * @param {string} query - Optional search text (?q=...)
   * @param {number} page - Page number (1-indexed)
   * @returns {Promise<{ count: number, next: string|null, previous: string|null, results: Array }>}
   */
  async searchCandidates(query = '', page = 1) {
    const params = { page };
    if (query && query.trim()) {
      params.q = query.trim();
    }
    const response = await apiClient.get('/recruiter/candidates/', { params });
    if (Array.isArray(response.data)) {
      return { count: response.data.length, next: null, previous: null, results: response.data };
    }
    return response.data;
  },

  /**
   * Verify a credential as an authenticated recruiter (logs VerificationRecord with verifier).
   * Calls GET /api/v1/recruiter/verify/{credentialId}/
   *
   * @param {string} credentialId
   * @returns {Promise<Object>}
   */
  async verifyCredential(credentialId) {
    const trimmedId = credentialId?.trim();
    const response = await apiClient.get(`/recruiter/verify/${encodeURIComponent(trimmedId)}/`);
    return response.data;
  },

  /**
   * Fetch the authenticated recruiter's own verification history.
   * Calls GET /api/v1/recruiter/verifications/
   *
   * @returns {Promise<Array>}
   */
  async getVerifications() {
    const response = await apiClient.get('/recruiter/verifications/');
    return Array.isArray(response.data) ? response.data : (response.data?.results || []);
  },
};

export default recruiterService;

