import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Verification Service (Phase 9)
 * =============================================================================
 *
 * WHY THESE CALLS ARE UNAUTHENTICATED:
 * Academic credential verification is designed to be public — an employer,
 * recruiter, or admissions officer should be able to verify the authenticity
 * of a credential without needing to register or log into Educhain.
 *
 * Security & Privacy Safeguards:
 * 1. No PII: Responses only expose non-sensitive public metadata (credential type,
 *    title, issuing institution, issue date, and validity status). Student
 *    personal information (name, email, grades) is never returned.
 * 2. Rate Limiting: The backend enforces VerificationRateThrottle (e.g. 60 req/min)
 *    to prevent brute-force UUID enumeration attacks.
 * 3. Immutable Truth: Authenticity is mathematically verified against the
 *    cryptographic SHA-256 document hash anchored on the Ethereum-compatible blockchain.
 * =============================================================================
 */

export const verificationService = {
  /**
   * Verify a credential on-chain and in database by its unique UUID.
   * Calls GET /api/v1/verify/{credentialId}/
   * Returns: { result, credential_id, credential_type, title, institution_name, issue_date, issuer_trust_tier, issuer_status_warning }
   */
  async verifyById(credentialId) {
    const trimmedId = credentialId?.trim();
    const response = await apiClient.get(`/verify/${trimmedId}/`);
    return response.data;
  },

  /**
   * Verify document integrity by uploading the original file for SHA-256 hash comparison.
   * Calls POST /api/v1/verify/upload/
   * Returns: { result, credential_id, hash_match, computed_hash, stored_hash }
   */
  async verifyByDocument(credentialId, file) {
    const formData = new FormData();
    formData.append('credential_id', credentialId?.trim());
    formData.append('document', file);

    const response = await apiClient.post('/verify/upload/', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },
};

export default verificationService;
