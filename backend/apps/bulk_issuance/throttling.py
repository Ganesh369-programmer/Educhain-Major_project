from rest_framework.throttling import UserRateThrottle


class BulkValidatePreviewRateThrottle(UserRateThrottle):
    """
    Throttles CPU-intensive Excel validation and Pillow preview rendering endpoints
    to 30 requests per hour per authenticated user.
    """
    scope = 'bulk_validate_preview'
