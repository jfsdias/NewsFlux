from __future__ import annotations

import math
import random
import unittest
from datetime import date, timedelta

from services.reading_signals.affinity import (
    HALF_LIFE_DAYS,
    MAX_WEIGHT_DELTA,
    MIN_DECAYED_IMPRESSIONS,
    PRIOR_STRENGTH,
    DailyCounts,
    assess,
    beta_cdf,
    beta_quantile,
    classify,
    compute_affinity,
    credible_interval,
    weight_for,
)

# The incomplete beta has no stdlib implementation, so it is checked against closed forms:
# Beta(1,1) uniform, Beta(a,1) = x^a, Beta(1,b) = 1-(1-x)^b, Beta(2,2) = 3x^2-2x^3, the arcsine law
# Beta(1/2,1/2), and for integer a, b the binomial identity I_x(a,b) = P(Binomial(a+b-1, x) >= a).
# All comparisons use an absolute tolerance of 1e-9 (the continued fraction converges to ~1e-14).
TOL = 1e-9

TODAY = date(2026, 11, 28)


def rows(feed_id: int, days: int, impressions: int, opens: int, read_to_end: int = 0, stars: int = 0):
    return [
        DailyCounts(feed_id, TODAY - timedelta(days=offset), impressions, opens, read_to_end, stars)
        for offset in range(days)
    ]


def steady_reference():
    """Four feeds with 20 impressions and 1 open a day (5%)."""
    return [r for feed_id in (1, 2, 4, 5) for r in rows(feed_id, 30, 20, 1)]


def feed_three(extra_days: int):
    """Feed 3 opens once a day, plus two more on the most recent `extra_days` days."""
    return [
        DailyCounts(3, TODAY - timedelta(days=offset), 20, 1 + (2 if offset < extra_days else 0), 0, 0)
        for offset in range(30)
    ]


def by_feed(result):
    return {source["feed_id"]: source for source in result["sources"]}


class AffinityTests(unittest.TestCase):
    def test_affinity_is_volume_independent(self) -> None:
        result = by_feed(
            compute_affinity(rows(1, 20, impressions=200, opens=40) + rows(2, 20, impressions=10, opens=2), today=TODAY)
        )
        self.assertAlmostEqual(result[1]["affinity"], result[2]["affinity"], places=2)

    def test_more_selected_source_ranks_higher(self) -> None:
        result = by_feed(
            compute_affinity(rows(1, 20, impressions=20, opens=10) + rows(2, 20, impressions=20, opens=1), today=TODAY)
        )
        self.assertGreater(result[1]["affinity"], result[2]["affinity"])
        self.assertEqual(result[1]["state"], "preferred")
        self.assertEqual(result[2]["state"], "rarely_opened")
        self.assertGreater(result[1]["weight"], 1.0)
        self.assertLess(result[2]["weight"], 1.0)

    def test_sparse_source_stays_learning_and_neutral(self) -> None:
        result = by_feed(compute_affinity(rows(1, 20, 20, 5) + rows(2, 1, 5, 5), today=TODAY))
        self.assertEqual(result[2]["state"], "learning")
        self.assertEqual(result[2]["weight"], 1.0)
        self.assertLess(result[2]["decayed_impressions"], MIN_DECAYED_IMPRESSIONS)

    def test_weight_is_bounded(self) -> None:
        result = by_feed(
            compute_affinity(rows(1, 30, 50, 50) + rows(2, 30, 50, 0) + rows(3, 30, 500, 5), today=TODAY)
        )
        for source in result.values():
            self.assertGreaterEqual(source["weight"], 1 - MAX_WEIGHT_DELTA)
            self.assertLessEqual(source["weight"], 1 + MAX_WEIGHT_DELTA)

    def test_old_counts_decay(self) -> None:
        old = [DailyCounts(1, TODAY - timedelta(days=HALF_LIFE_DAYS), 100, 0, 0, 0)]
        fresh = [DailyCounts(1, TODAY, 100, 0, 0, 0)]
        decayed = by_feed(compute_affinity(old, today=TODAY))[1]["decayed_impressions"]
        current = by_feed(compute_affinity(fresh, today=TODAY))[1]["decayed_impressions"]
        self.assertAlmostEqual(decayed, current / 2, places=1)

    def test_reason_text_is_explicit(self) -> None:
        result = by_feed(compute_affinity(rows(1, 20, 20, 10) + rows(2, 20, 20, 1), today=TODAY))
        self.assertIn("open", result[1]["reason"])
        self.assertIn("rarely", result[2]["reason"])

    def test_empty_input(self) -> None:
        result = compute_affinity([], today=TODAY)
        self.assertEqual(result["sources"], [])
        self.assertEqual(result["account_open_rate"], 0.0)


class BetaTests(unittest.TestCase):
    def assertClose(self, actual: float, expected: float) -> None:
        self.assertLess(abs(actual - expected), TOL, f"{actual} != {expected}")

    def test_uniform(self) -> None:
        for x in (0.0, 0.01, 0.3, 0.5, 0.99, 1.0):
            self.assertClose(beta_cdf(x, 1, 1), x)
        for p in (0.05, 0.5, 0.95):
            self.assertClose(beta_quantile(p, 1, 1), p)

    def test_power_and_complement_closed_forms(self) -> None:
        for a in (0.5, 2, 7.5, 40):
            for x in (0.05, 0.4, 0.9):
                self.assertClose(beta_cdf(x, a, 1), x**a)
                self.assertClose(beta_cdf(x, 1, a), 1 - (1 - x) ** a)
        self.assertClose(beta_quantile(0.95, 2, 1), math.sqrt(0.95))

    def test_beta_2_2_and_arcsine(self) -> None:
        for x in (0.1, 0.25, 0.5, 0.8):
            self.assertClose(beta_cdf(x, 2, 2), 3 * x**2 - 2 * x**3)
            self.assertClose(beta_cdf(x, 0.5, 0.5), 2 / math.pi * math.asin(math.sqrt(x)))

    def test_integer_parameters_match_the_binomial_identity(self) -> None:
        for a, b in ((5, 3), (1, 9), (12, 30), (40, 120), (3, 200)):
            n = a + b - 1
            for x in (0.02, 0.1, 0.25, 0.5, 0.8):
                binomial = sum(math.comb(n, j) * x**j * (1 - x) ** (n - j) for j in range(a, n + 1))
                self.assertClose(beta_cdf(x, a, b), binomial)

    def test_symmetry_and_monotonic(self) -> None:
        for a, b in ((0.6, 84.4), (2.5, 7.5), (30, 3)):
            previous = 0.0
            for step in range(1, 100):
                x = step / 100
                value = beta_cdf(x, a, b)
                self.assertClose(value, 1 - beta_cdf(1 - x, b, a))
                self.assertGreaterEqual(value, previous)
                previous = value

    def test_quantile_inverts_the_cdf(self) -> None:
        for a, b in ((0.6, 84.4), (1, 1), (6.6, 79.4), (150, 2000)):
            for p in (0.05, 0.5, 0.95):
                self.assertClose(beta_cdf(beta_quantile(p, a, b), a, b), p)

    def test_credible_interval_is_ordered_and_contains_the_mean(self) -> None:
        low, high = credible_interval(6.6, 79.4)
        self.assertLess(low, 6.6 / 86)
        self.assertGreater(high, 6.6 / 86)
        self.assertClose(beta_cdf(high, 6.6, 79.4) - beta_cdf(low, 6.6, 79.4), 0.9)

    def test_invalid_arguments(self) -> None:
        with self.assertRaises(ValueError):
            beta_cdf(0.5, 0, 1)
        with self.assertRaises(ValueError):
            beta_quantile(0.0, 1, 1)


class ClassificationTests(unittest.TestCase):
    def test_label_thresholds_use_the_credible_interval(self) -> None:
        self.assertEqual(classify(100, 1.3, 2.0), "preferred")
        self.assertEqual(classify(100, 1.2, 2.0), "neutral")  # point estimate may be high, evidence is not
        self.assertEqual(classify(100, 0.2, 0.5), "rarely_opened")
        self.assertEqual(classify(100, 0.2, 0.55), "neutral")

    def test_learning_gate_applies_only_without_a_verdict(self) -> None:
        self.assertEqual(classify(MIN_DECAYED_IMPRESSIONS - 1, 0.8, 1.2), "learning")
        self.assertEqual(classify(MIN_DECAYED_IMPRESSIONS, 0.8, 1.2), "neutral")
        self.assertEqual(MIN_DECAYED_IMPRESSIONS, 20)
        self.assertEqual(classify(5, 1.4, 4.0), "preferred")  # a confident verdict beats the gate

    def test_one_click_does_not_flip_a_label_at_the_gate(self) -> None:
        prior = 0.05
        for impressions in (19.0, 20.0, 21.0):
            labels = {classify(impressions, a.ratio_low, a.ratio_high) for a in (assess(impressions, o, prior) for o in (1, 2))}
            self.assertLessEqual(labels, {"learning", "neutral"})

    def test_hysteresis_enter_and_exit_preferred(self) -> None:
        self.assertEqual(classify(100, 1.2, 2.0), "neutral")
        self.assertEqual(classify(100, 1.2, 2.0, "preferred"), "preferred")  # between 1.10 and 1.25: kept
        self.assertEqual(classify(100, 1.10, 2.0, "preferred"), "preferred")
        self.assertEqual(classify(100, 1.09, 2.0, "preferred"), "neutral")  # exit
        self.assertEqual(classify(100, 1.2, 2.0, "neutral"), "neutral")  # entry still needs 1.25

    def test_hysteresis_enter_and_exit_rarely_opened(self) -> None:
        self.assertEqual(classify(100, 0.1, 0.55), "neutral")
        self.assertEqual(classify(100, 0.1, 0.55, "rarely_opened"), "rarely_opened")
        self.assertEqual(classify(100, 0.1, 0.60, "rarely_opened"), "rarely_opened")
        self.assertEqual(classify(100, 0.1, 0.61, "rarely_opened"), "neutral")
        self.assertEqual(classify(100, 0.1, 0.55, "preferred"), "neutral")

    def test_previous_state_flows_through_compute_affinity(self) -> None:
        # Feed 3 is between the entry (lower bound 1.25x) and exit (1.10x) thresholds.
        data = steady_reference() + feed_three(7)
        fresh = by_feed(compute_affinity(data, today=TODAY))[3]
        kept = by_feed(compute_affinity(data, today=TODAY, previous={3: "preferred"}))[3]
        self.assertEqual(fresh["state"], "neutral")
        self.assertEqual(kept["state"], "preferred")
        self.assertEqual(kept["weight"], fresh["weight"])  # the weight never depends on the label
        below_exit = steady_reference() + feed_three(3)
        self.assertEqual(by_feed(compute_affinity(below_exit, today=TODAY, previous={3: "preferred"}))[3]["state"], "neutral")
        above_entry = steady_reference() + feed_three(10)
        self.assertEqual(by_feed(compute_affinity(above_entry, today=TODAY))[3]["state"], "preferred")

    def test_prior_leaves_the_estimated_source_out(self) -> None:
        # Two sources at 5% and one at 15%: the 15% source is compared with the 5% of the others,
        # not with the pooled 8.3% that its own opens would have lifted.
        data = [r for feed_id in (1, 2) for r in rows(feed_id, 30, 20, 1)] + rows(3, 30, 20, 3)
        source = by_feed(compute_affinity(data, today=TODAY))[3]
        impressions = sum(r.impressions * 0.5 ** ((TODAY - r.day).days / HALF_LIFE_DAYS) for r in rows(3, 30, 20, 3))
        opens = sum(r.opens * 0.5 ** ((TODAY - r.day).days / HALF_LIFE_DAYS) for r in rows(3, 30, 20, 3))
        self.assertAlmostEqual(source["affinity"], assess(impressions, opens, 0.05).mean, places=4)
        leaked = assess(impressions, opens, (2 * 1 + 3) / (3 * 20)).mean
        self.assertGreater(abs(source["affinity"] - leaked), 0.001)  # the pooled prior would have changed the verdict

    def test_prior_falls_back_to_the_account_rate_without_other_evidence(self) -> None:
        only = by_feed(compute_affinity(rows(1, 30, 20, 3), today=TODAY))[1]
        self.assertEqual(only["state"], "neutral")  # compared with itself: no verdict
        others_never_opened = by_feed(compute_affinity(rows(1, 30, 20, 0) + rows(2, 30, 20, 3), today=TODAY))[2]
        self.assertIsNotNone(others_never_opened["open_rate_low"])

    def test_prior_zero_is_learning_with_neutral_weight(self) -> None:
        result = by_feed(compute_affinity(rows(1, 30, 20, 0) + rows(2, 30, 20, 0), today=TODAY, previous={1: "preferred"}))
        for source in result.values():
            self.assertEqual((source["state"], source["weight"]), ("learning", 1.0))
            self.assertIsNone(source["open_rate_low"])

    def test_response_fields_are_backward_compatible_plus_the_interval(self) -> None:
        source = compute_affinity(rows(1, 20, 20, 10) + rows(2, 20, 20, 1), today=TODAY)["sources"][0]
        legacy = {
            "feed_id", "decayed_impressions", "decayed_opens", "decayed_read_to_end", "decayed_stars",
            "affinity", "read_to_end_rate", "state", "weight", "reason",
        }  # fmt: skip
        self.assertEqual(set(source), legacy | {"open_rate_low", "open_rate_high"})
        self.assertLess(source["open_rate_low"], source["affinity"])
        self.assertGreater(source["open_rate_high"], source["affinity"])
        self.assertEqual(source["open_rate_low"], round(source["open_rate_low"], 4))

    def test_affinity_is_the_posterior_mean(self) -> None:
        imp, opn, prior = 40.0, 6.0, 0.1
        self.assertAlmostEqual(
            assess(imp, opn, prior).mean, (opn + PRIOR_STRENGTH * prior) / (imp + PRIOR_STRENGTH), places=12
        )


class WeightTests(unittest.TestCase):
    def test_weight_has_no_step_at_any_threshold(self) -> None:
        # Dense sweep of the (ratio_low, ratio_high) pairs a feed can produce: the interval has
        # positive width, so ratio_high >= ratio_low. Adjacent samples differ by 0.001 in ratio.
        previous = None
        largest = 0.0
        for index in range(0, 4001):
            ratio = index / 1000  # 0.000 .. 4.000
            weight = weight_for(ratio * 0.8, ratio * 1.2)
            self.assertGreaterEqual(weight, 1 - MAX_WEIGHT_DELTA)
            self.assertLessEqual(weight, 1 + MAX_WEIGHT_DELTA)
            if previous is not None:
                largest = max(largest, abs(weight - previous))
            previous = weight
        self.assertLess(largest, 0.01)

    def test_weight_follows_the_bound_nearest_one(self) -> None:
        self.assertEqual(weight_for(0.8, 1.3), 1.0)  # interval contains 1
        self.assertAlmostEqual(weight_for(1.5, 2.0), 1 + 0.3 * math.log2(1.5))
        self.assertAlmostEqual(weight_for(0.2, 0.7), 1 + 0.3 * math.log2(0.7))
        self.assertEqual(weight_for(8.0, 9.0), 1.3)
        self.assertEqual(weight_for(0.01, 0.05), 0.7)

    def test_end_to_end_weight_is_continuous_in_the_number_of_opens(self) -> None:
        # One more open per step, through neutral and into preferred (the label changes at k=9).
        weights = []
        states = []
        for extra_days in range(0, 31):
            source = by_feed(compute_affinity(steady_reference() + feed_three(extra_days), today=TODAY))[3]
            weights.append(source["weight"])
            states.append(source["state"])
        self.assertEqual(weights, sorted(weights))
        self.assertIn("neutral", states)
        self.assertIn("preferred", states)
        self.assertLess(max(b - a for a, b in zip(weights, weights[1:])), 0.03)

    def test_ratio_just_below_and_above_half_no_longer_jumps(self) -> None:
        self.assertLess(abs(weight_for(0.2, 0.51) - weight_for(0.2, 0.50)), 0.01)


def simulate_feed(rng: random.Random, rate: float, per_day: int, days: int):
    return [
        DailyCounts(0, TODAY - timedelta(days=offset), per_day, sum(rng.random() < rate for _ in range(per_day)), 0, 0)
        for offset in range(days)
    ]


class MonteCarloTests(unittest.TestCase):
    """Seeded and deterministic. Scenario from the QA report: 300 feeds with the same true open rate."""

    def test_identical_feeds_are_almost_never_labelled(self) -> None:
        # Reference: the previous point-estimate rule mislabelled about 41% of these feeds.
        rng = random.Random(20261128)
        data = []
        for feed_id in range(1, 301):
            data += [
                DailyCounts(feed_id, row.day, row.impressions, row.opens, 0, 0)
                for row in simulate_feed(rng, rate=0.03, per_day=3, days=30)
            ]
        sources = compute_affinity(data, today=TODAY)["sources"]
        labelled = [s for s in sources if s["state"] in ("preferred", "rarely_opened")]
        self.assertEqual(len(sources), 300)
        self.assertLessEqual(len(labelled) / 300, 0.02)
        for source in sources:
            self.assertLessEqual(abs(source["weight"] - 1.0), 0.3)

    def test_identical_feeds_stay_unlabelled_across_seeds(self) -> None:
        total = labelled = 0
        for seed in (1, 2, 3):
            rng = random.Random(seed)
            data = []
            for feed_id in range(1, 151):
                data += [
                    DailyCounts(feed_id, row.day, row.impressions, row.opens, 0, 0)
                    for row in simulate_feed(rng, rate=0.03, per_day=3, days=30)
                ]
            sources = compute_affinity(data, today=TODAY)["sources"]
            total += len(sources)
            labelled += sum(s["state"] in ("preferred", "rarely_opened") for s in sources)
        self.assertLessEqual(labelled / total, 0.02)

    def power(self, *, per_day: int, days: int, seed: int, trials: int = 200) -> float:
        # Account rate 3% (the many ordinary feeds); one feed opens 3x as often. The feed is
        # assessed against that account rate directly: a single feed barely moves the pooled rate.
        rng = random.Random(seed)
        hits = 0
        for _ in range(trials):
            rows_ = simulate_feed(rng, rate=0.09, per_day=per_day, days=days)
            impressions = sum(r.impressions * 0.5 ** ((TODAY - r.day).days / HALF_LIFE_DAYS) for r in rows_)
            opens = sum(r.opens * 0.5 ** ((TODAY - r.day).days / HALF_LIFE_DAYS) for r in rows_)
            a = assess(impressions, opens, 0.03)
            hits += classify(impressions, a.ratio_low, a.ratio_high) == "preferred"
        return hits / trials

    def test_a_triple_rate_feed_is_found_within_30_days_when_read_regularly(self) -> None:
        # Measured 91.5% for 8 impressions a day. At 3 a day the rule is deliberately cautious
        # (about 42% after 30 days, about 65% after 60, 75% after 90): too little evidence to exclude 1.25x.
        self.assertGreaterEqual(self.power(per_day=8, days=30, seed=7), 0.80)

    def test_a_triple_rate_feed_is_found_eventually_at_low_volume(self) -> None:
        self.assertGreaterEqual(self.power(per_day=3, days=60, seed=7), 0.60)
        self.assertLess(self.power(per_day=3, days=30, seed=7), 0.60)  # documents the known limit


if __name__ == "__main__":
    unittest.main()
