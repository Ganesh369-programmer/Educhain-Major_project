from rest_framework.throttling import UserRateThrottle


class CandidateSearchRateThrottle(UserRateThrottle):
    """
    Throttles recruiter candidate searches (GET /api/v1/recruiter/candidates/)
    to prevent bulk scraping of public student profiles.
    """
    scope = 'recruiter_search'

