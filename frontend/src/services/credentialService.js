import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Credential Service
 * =============================================================================
 *
 * Implements endpoints specified in docs/API_SPECIFICATION.md:
 * - POST /api/v1/credentials/issue/ (multipart/form-data)
 * - GET  /api/v1/credentials/ (list, filtered by role/params)
 * - GET  /api/v1/credentials/{id}/ (detail)
 * =============================================================================
 */

export const credentialService = {
  /**
   * Issue a single academic credential anchored on the blockchain.
   * Calls POST /api/v1/credentials/issue/ (multipart/form-data)
   *
   * @param {FormData|Object} data - Credential payload:
   *   - student_email (string)
   *   - credential_type (string, e.g. 'Degree', 'Certificate')
   *   - title (string, e.g. 'Bachelor of Computer Science')
   *   - issue_date (string, YYYY-MM-DD)
   *   - document (File)
   * @returns {Promise<{id: string, status: string, tx_hash: string, document_hash: string, ipfs_cid: string}>}
   */
  async issue(data) {
    let payload = data;

    if (!(data instanceof FormData)) {
      payload = new FormData();
      Object.entries(data).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          payload.append(key, value);
        }
      });
    }

    const response = await apiClient.post('/credentials/issue/', payload, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });

    return response.data;
  },

  /**
   * Fetch credential details by ID.
   * Calls GET /api/v1/credentials/{id}/
   *
   * @param {string} id - Credential UUID
   * @returns {Promise<Object>}
   */
  async getById(id) {
    const trimmedId = id?.trim();
    const response = await apiClient.get(`/credentials/${trimmedId}/`);
    return response.data;
  },

  /**
   * List credentials accessible to current user (scoped by role on backend).
   * Calls GET /api/v1/credentials/
   *
   * @param {Object} params - Query parameters (status, institution_id, student_id)
   * @returns {Promise<Array|Object>}
   */
  async list(params = {}) {
    const response = await apiClient.get('/credentials/', { params });
    return response.data;
  },

  /**
   * Revoke an active credential on the blockchain.
   * Calls POST /api/v1/credentials/{id}/revoke/
   *
   * @param {string} credentialId - Credential UUID
   * @param {string} reason - Required justification for revocation
   * @returns {Promise<{id: string, status: string, tx_hash: string}>}
   */
  async revoke(credentialId, reason) {
    const trimmedId = credentialId?.trim();
    const response = await apiClient.post(`/credentials/${trimmedId}/revoke/`, {
      reason,
    });
    return response.data;
  },
};

export default credentialService;
