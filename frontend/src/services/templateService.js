import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * Template Service (Bulk Issuance Phase B1)
 * =============================================================================
 *
 * Calls the backend certificate template endpoints:
 * - GET    /api/v1/templates/                (list own templates)
 * - POST   /api/v1/templates/                (upload PNG/JPG template)
 * - GET    /api/v1/templates/{id}/           (detail + fields)
 * - PUT    /api/v1/templates/{id}/fields/    (replace all field boxes atomically)
 * - DELETE /api/v1/templates/{id}/           (delete template + image file)
 * - GET    /api/v1/templates/{id}/image/     (authenticated owner-only image stream)
 * =============================================================================
 */

export const templateService = {
  async list() {
    const response = await apiClient.get('/templates/');
    return Array.isArray(response.data) ? response.data : (response.data?.results || []);
  },

  async getById(id) {
    const response = await apiClient.get(`/templates/${encodeURIComponent(id)}/`);
    return response.data;
  },

  async upload(name, imageFile) {
    const formData = new FormData();
    formData.append('name', name.trim());
    formData.append('image_file', imageFile);

    const response = await apiClient.post('/templates/', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  async saveFields(id, fields) {
    const response = await apiClient.put(`/templates/${encodeURIComponent(id)}/fields/`, {
      fields,
    });
    return response.data;
  },

  async remove(id) {
    await apiClient.delete(`/templates/${encodeURIComponent(id)}/`);
  },

  /**
   * Fetches the private template image using the authenticated Axios client
   * (so the Bearer token is attached) and returns a temporary Blob object URL.
   * Caller should call URL.revokeObjectURL(url) when unmounting.
   */
  async fetchImageObjectUrl(id) {
    const response = await apiClient.get(`/templates/${encodeURIComponent(id)}/image/`, {
      responseType: 'blob',
    });
    return URL.createObjectURL(response.data);
  },
};

export default templateService;
