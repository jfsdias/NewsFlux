"""Per-source affinity from daily aggregates (NF-E08, ADR 0002). Pure and deterministic."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date

HALF_LIFE_DAYS = 30
PRIOR_STRENGTH = 20  # pseudo-impressions at the open rate of the account's other sources (Beta prior strength K)
MIN_DECAYED_IMPRESSIONS = 20  # below this a source without a confident verdict is still "learning"
PREFERRED_RATIO = 1.25  # enter "preferred" when the credible interval's lower bound is this far above the account rate
RARELY_OPENED_RATIO = 0.5  # enter "rarely_opened" when the upper bound is at most this share of the account rate
PREFERRED_EXIT_RATIO = 1.10  # a preferred source stays preferred while the lower bound stays at or above this
RARELY_OPENED_EXIT_RATIO = 0.60  # a rarely opened source stays so while the upper bound stays at or below this
CREDIBLE_MASS = 0.90  # central credible interval: 5th to 95th percentile
MAX_WEIGHT_DELTA = 0.3  # Home weight stays within [0.7, 1.3]

_REASONS = {
    "learning": "Not enough reading yet to learn about this source.",
    "neutral": "You open stories from this source about as often as from your other sources.",
    "preferred": "You open more of the stories you see from this source than from your other sources.",
    "rarely_opened": "You rarely open the stories you see from this source.",
}

# --- Beta distribution (stdlib only) -------------------------------------------------------------
# Regularized incomplete beta I_x(a, b) by the continued fraction of Numerical Recipes (betacf,
# modified Lentz). Deterministic; accurate to about 1e-12 for the parameters used here.

_TINY = 1e-300
_CF_EPS = 1e-14


def _betacf(a: float, b: float, x: float) -> float:
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    d = 1.0 / (d if abs(d) > _TINY else _TINY)
    h = d
    for m in range(1, 200 + int(8 * math.sqrt(qab)) + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > _TINY else _TINY)
        c = 1.0 + aa / c
        c = c if abs(c) > _TINY else _TINY
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > _TINY else _TINY)
        c = 1.0 + aa / c
        c = c if abs(c) > _TINY else _TINY
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < _CF_EPS:
            break
    return h


def beta_cdf(x: float, a: float, b: float) -> float:
    """Regularized incomplete beta function I_x(a, b), the CDF of Beta(a, b); a, b > 0."""
    if a <= 0 or b <= 0:
        raise ValueError("beta parameters must be positive")
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    log_front = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x)
    front = math.exp(log_front)
    if x < (a + 1.0) / (a + b + 2.0):
        return min(1.0, front * _betacf(a, b, x) / a)
    return max(0.0, 1.0 - front * _betacf(b, a, 1.0 - x) / b)


def beta_quantile(p: float, a: float, b: float) -> float:
    """Inverse of `beta_cdf` by bisection (the CDF is monotone), 64 halvings of [0, 1]."""
    if not 0.0 < p < 1.0:
        raise ValueError("p must be strictly between 0 and 1")
    lo, hi = 0.0, 1.0
    for _ in range(64):
        mid = (lo + hi) / 2.0
        if beta_cdf(mid, a, b) < p:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2.0


def credible_interval(a: float, b: float, mass: float = CREDIBLE_MASS) -> tuple[float, float]:
    tail = (1.0 - mass) / 2.0
    return beta_quantile(tail, a, b), beta_quantile(1.0 - tail, a, b)


# --- Assessment ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class DailyCounts:
    feed_id: int
    day: date
    impressions: int
    opens: int
    read_to_end: int
    stars: int


@dataclass(frozen=True)
class Assessment:
    mean: float
    low: float  # 5th percentile of the open rate
    high: float  # 95th percentile of the open rate
    ratio_low: float
    ratio_high: float


def _decay(day: date, today: date) -> float:
    age = max(0, (today - day).days)
    return 0.5 ** (age / HALF_LIFE_DAYS)


def assess(impressions: float, opens: float, prior: float) -> Assessment:
    """Posterior Beta(K*prior + opens, K*(1-prior) + unopened) of a source's open rate; prior in (0, 1]."""
    a = PRIOR_STRENGTH * prior + opens
    b = PRIOR_STRENGTH * (1.0 - prior) + max(0.0, impressions - opens)
    mean = a / (a + b)
    low, high = credible_interval(a, max(b, 1e-9))
    return Assessment(mean, low, high, low / prior, high / prior)


def classify(
    impressions: float, ratio_low: float, ratio_high: float, previous: str | None = None
) -> str:
    if ratio_low >= PREFERRED_RATIO:
        return "preferred"
    if ratio_high <= RARELY_OPENED_RATIO:
        return "rarely_opened"
    # Hysteresis: a source that already holds a verdict keeps it until the evidence clearly leaves it.
    if previous == "preferred" and ratio_low >= PREFERRED_EXIT_RATIO:
        return "preferred"
    if previous == "rarely_opened" and ratio_high <= RARELY_OPENED_EXIT_RATIO:
        return "rarely_opened"
    return "learning" if impressions < MIN_DECAYED_IMPRESSIONS else "neutral"


def weight_for(ratio_low: float, ratio_high: float) -> float:
    """Continuous Home weight: follows the interval bound nearest to 1, so it never jumps at a threshold."""
    if ratio_low > 1.0:
        effective = ratio_low
    elif ratio_high < 1.0:
        effective = ratio_high
    else:
        effective = 1.0
    if effective <= 0.0:
        return 1.0 - MAX_WEIGHT_DELTA
    return 1.0 + max(-MAX_WEIGHT_DELTA, min(MAX_WEIGHT_DELTA, MAX_WEIGHT_DELTA * math.log2(effective)))


def _leave_one_out_prior(other_impressions: float, other_opens: float, account_rate: float) -> float:
    """Open rate of the account's *other* sources, so a source is never compared with itself.

    A prior that includes the source being estimated pulls its own verdict toward "average". When the others
    give no usable rate (the source is the only one, or none of the others was ever opened) the account-wide
    rate is used: it is the only evidence there is, and it keeps the verdict near neutral.
    """
    if other_impressions > 1e-9 and other_opens > 1e-9:  # subtraction residue is not evidence
        return min(1.0, other_opens / other_impressions)
    return account_rate


def compute_affinity(rows: list[DailyCounts], *, today: date, previous: dict[int, str] | None = None) -> dict:
    """Pure. `previous` maps feed_id to the state last reported for it (hysteresis); None means no history."""
    previous = previous or {}
    totals: dict[int, list[float]] = {}
    for row in rows:
        factor = _decay(row.day, today)
        acc = totals.setdefault(row.feed_id, [0.0, 0.0, 0.0, 0.0])
        acc[0] += row.impressions * factor
        acc[1] += row.opens * factor
        acc[2] += row.read_to_end * factor
        acc[3] += row.stars * factor

    seen = sum(acc[0] for acc in totals.values())
    opened = sum(acc[1] for acc in totals.values())
    prior = min(1.0, opened / seen) if seen > 0 else 0.0

    sources = []
    for feed_id, (impressions, opens, read_to_end, stars) in totals.items():
        source_prior = _leave_one_out_prior(seen - impressions, opened - opens, prior)
        if source_prior > 0:
            assessment = assess(impressions, opens, source_prior)
            affinity = assessment.mean
            state = classify(impressions, assessment.ratio_low, assessment.ratio_high, previous.get(feed_id))
            weight = 1.0 if state == "learning" else weight_for(assessment.ratio_low, assessment.ratio_high)
            low, high = round(assessment.low, 4), round(assessment.high, 4)
        else:
            affinity = opens / (impressions + PRIOR_STRENGTH)
            state, weight, low, high = "learning", 1.0, None, None
        sources.append(
            {
                "feed_id": feed_id,
                "decayed_impressions": round(impressions, 2),
                "decayed_opens": round(opens, 2),
                "decayed_read_to_end": round(read_to_end, 2),
                "decayed_stars": round(stars, 2),
                "affinity": round(affinity, 4),
                "open_rate_low": low,
                "open_rate_high": high,
                "read_to_end_rate": round(read_to_end / opens, 4) if opens > 0 else None,
                "state": state,
                "weight": round(weight, 4),
                "reason": _REASONS[state],
            }
        )
    sources.sort(key=lambda source: (-source["affinity"], source["feed_id"]))
    return {
        "half_life_days": HALF_LIFE_DAYS,
        "account_open_rate": round(prior, 4),
        "sources": sources,
    }
