import apiClient from '../utils/apiClient';
import credentialService from './credentialService';

/**
 * =============================================================================
 * Student Service
 * =============================================================================
 *
 * Implements endpoints specified in docs/API_SPECIFICATION.md:
 * - GET   /api/v1/student/profile/                          (get own student profile)
 * - PATCH /api/v1/student/profile/                          (toggle public_profile_enabled)
 * - GET   /api/v1/student/profile/public/{studentId}/       (public career profile)
 * - GET   /api/v1/student/credentials/                      (list own credentials)
 * - POST  /api/v1/student/credentials/{id}/share/           (create a share link)
 * - GET   /api/v1/student/credentials/{id}/shares/          (list past shares)
 *
 * Reuses credentialService for credential detail lookup.
 * =============================================================================
 */

export const studentService = {
  /**
   * Fetch the authenticated student's own profile (includes id and public_profile_enabled).
   * Calls GET /api/v1/student/profile/
   *
   * @returns {Promise<Object>}
   */
  async getProfile() {
    const response = await apiClient.get('/student/profile/');
    return response.data;
  },

  /**
   * Update the authenticated student's own profile (e.g. toggle public_profile_enabled).
   * Calls PATCH /api/v1/student/profile/
   *
   * @param {{ public_profile_enabled: boolean }} data
   * @returns {Promise<Object>}
   */
  async updateProfile(data) {
    const response = await apiClient.patch('/student/profile/', data);
    return response.data;
  },

  /**
   * Fetch a student's public career profile by StudentProfile UUID (no auth required).
   * Calls GET /api/v1/student/profile/public/{studentId}/
   *
   * @param {string} studentId - StudentProfile UUID
   * @returns {Promise<{ id: string, full_name: string, credentials: Array }>}
   */
  async getPublicProfile(studentId) {
    const trimmedId = studentId?.trim();
    const response = await apiClient.get(`/student/profile/public/${encodeURIComponent(trimmedId)}/`);
    return response.data;
  },

  /**
   * Fetch credentials issued to the currently authenticated student.
   * Calls GET /api/v1/student/credentials/
   *
   * @param {Object} params - Optional query filters (e.g. status)
   * @returns {Promise<Array>} List of credentials
   */
  async getCredentials(params = {}) {
    try {
      const response = await apiClient.get('/student/credentials/', { params });
      return Array.isArray(response.data) ? response.data : (response.data?.results || []);
    } catch (err) {
      // Fallback: if student/credentials is routed as /credentials/ (which also scopes by role)
      if (err.response?.status === 404) {
        const fallback = await apiClient.get('/credentials/', { params });
        return Array.isArray(fallback.data) ? fallback.data : (fallback.data?.results || []);
      }
      throw err;
    }
  },

  /**
   * Fetch full record for a specific credential.
   * Reuses credentialService.getById to prevent code duplication.
   *
   * @param {string} id - Credential UUID
   * @returns {Promise<Object>}
   */
  async getCredentialById(id) {
    return credentialService.getById(id);
  },

  /**
   * Create a selective-disclosure share link for a credential the student owns.
   * Calls POST /api/v1/student/credentials/{id}/share/
   *
   * @param {string} credentialId - Credential UUID
   * @param {string[]} visibleFields - Field names to expose in the shared view
   * @param {string|null} expiresAt - ISO 8601 datetime string, or null for no expiry
   * @returns {Promise<Object>} { share_token, public_url, qr_code_url, visible_fields, expires_at, created_at }
   */
  async createShare(credentialId, visibleFields, expiresAt = null) {
    const payload = { visible_fields: visibleFields };
    if (expiresAt) payload.expires_at = expiresAt;
    const response = await apiClient.post(`/student/credentials/${credentialId}/share/`, payload);
    return response.data;
  },

  /**
   * List previously generated share links for a credential the student owns.
   * Calls GET /api/v1/student/credentials/{id}/shares/
   *
   * @param {string} credentialId - Credential UUID
   * @returns {Promise<Array>} List of share records
   */
  async listShares(credentialId) {
    const response = await apiClient.get(`/student/credentials/${credentialId}/shares/`);
    return Array.isArray(response.data) ? response.data : (response.data?.results || []);
  },

  /**
   * Request a 6-digit verification code sent to the logged-in user's own email.
   * Calls POST /api/v1/auth/email/send-code/
   */
  async sendEmailVerificationCode() {
    const response = await apiClient.post('/auth/email/send-code/', {});
    return response.data;
  },

  /**
   * Submit a 6-digit email verification code.
   * On success, backend marks email_verified=True and auto-claims matching credentials.
   * Calls POST /api/v1/auth/email/verify/
   */
  async verifyEmailCode(code) {
    const response = await apiClient.post('/auth/email/verify/', { code });
    return response.data; // { verified: true, claimed_count: N }
  },

  /**
   * Claim any newly issued UNCLAIMED credentials for an already-verified student.
   * Calls POST /api/v1/credentials/claim/
   */
  async claimCredentials() {
    const response = await apiClient.post('/credentials/claim/', {});
    return response.data; // { claimed_count: N }
  },

  /**
   * Fetch count of UNCLAIMED credentials matching the verified student's email.
   * Calls GET /api/v1/credentials/claimable-count/
   */
  async getClaimableCount() {
    const response = await apiClient.get('/credentials/claimable-count/');
    return response.data?.count ?? 0;
  },
};

export default studentService;
