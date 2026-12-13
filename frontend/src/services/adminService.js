import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Admin Service (Phase 4 & Admin Portal)
 * =============================================================================
 *
 * Implements endpoints specified in docs/API_SPECIFICATION.md:
 * - GET  /api/v1/institutions/                  (list, filterable by status/type)
 * - GET  /api/v1/institutions/{id}/             (detail)
 * - POST /api/v1/institutions/{id}/approve/     (approve + on-chain whitelist)
 * - POST /api/v1/institutions/{id}/reject/      (reject with reason)
 * - GET  /api/v1/issuers/{id}/wallet/           (on-chain whitelist check)
 * =============================================================================
 */

export const adminService = {
  /**
   * List all institutions with optional status and institution_type filters.
   * Calls GET /api/v1/institutions/
   *
   * @param {{ status?: string, institution_type?: string }} params
   * @returns {Promise<Array>}
   */
  async listInstitutions(params = {}) {
    const cleanParams = {};
    if (params.status) cleanParams.status = params.status;
    if (params.institution_type) cleanParams.institution_type = params.institution_type;

    const response = await apiClient.get('/institutions/', { params: cleanParams });
    return Array.isArray(response.data) ? response.data : (response.data?.results || []);
  },

  /**
   * Fetch full details for a single institution.
   * Calls GET /api/v1/institutions/{id}/
   *
   * @param {string} id
   * @returns {Promise<Object>}
   */
  async getInstitution(id) {
    const response = await apiClient.get(`/institutions/${encodeURIComponent(id?.trim())}/`);
    return response.data;
  },

  /**
   * Approve a PENDING institution and whitelist it on-chain via approveIssuer().
   * Calls POST /api/v1/institutions/{id}/approve/
   *
   * @param {string} id
   * @param {number} trustTier - 1 (University), 2 (Registered organisation), or 3 (Unverified)
   * @returns {Promise<{ id: string, status: string, wallet_address: string, registered_wallet_address: string, tx_hash: string }>}
   */
  async approve(id, trustTier) {
    const response = await apiClient.post(
      `/institutions/${encodeURIComponent(id?.trim())}/approve/`,
      { trust_tier: Number(trustTier) }
    );
    return response.data;
  },

  /**
   * Reject a PENDING institution with a mandatory reason.
   * Calls POST /api/v1/institutions/{id}/reject/
   *
   * @param {string} id
   * @param {string} reason
   * @returns {Promise<{ id: string, status: string }>}
   */
  async reject(id, reason) {
    const response = await apiClient.post(
      `/institutions/${encodeURIComponent(id?.trim())}/reject/`,
      { reason }
    );
    return response.data;
  },

  /**
   * Query the smart contract directly for whether an institution's wallet
   * is whitelisted on-chain.
   * Calls GET /api/v1/issuers/{id}/wallet/
   *
   * @param {string} id - Institution UUID
   * @returns {Promise<{ wallet_address: string, is_whitelisted_onchain: boolean }>}
   */
  async getWalletStatus(id) {
    const response = await apiClient.get(`/issuers/${encodeURIComponent(id?.trim())}/wallet/`);
    return response.data;
  },
};

export default adminService;

