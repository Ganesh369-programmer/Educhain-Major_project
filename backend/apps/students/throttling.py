from rest_framework.throttling import SimpleRateThrottle


class PublicProfileRateThrottle(SimpleRateThrottle):
    """
    Throttles unauthenticated lookups on GET /api/v1/student/profile/public/{student_id}/
    by client IP address to prevent profile enumeration scraping.
    """
    scope = 'public_profile'

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {
            'scope': self.scope,
            'ident': ident,
        }

