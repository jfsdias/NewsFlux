"""Shared pinned-DNS HTTP client and content assessment helpers.

The server-side content fallback service (WallHop path B) was retired; these
modules remain only because other services import them. See
docs/adr/0001-content-fallback-service.md.
"""

from services.content_fallback.content import ContentAssessment, assess_content

__all__ = ["ContentAssessment", "assess_content"]
