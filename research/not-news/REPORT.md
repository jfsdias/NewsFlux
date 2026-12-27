# Telling news from what is not news — measurement (2026-12-27)

The rules in `src/utils/not-news/` were measured on real headlines from public feeds. The headlines
stay out of this repository; `examples.jsonl` holds invented ones in the same shapes, and the unit
tests run on them.

## Method

- Three sets of sites, none shared between sets: **dev** (rules written against it), **test** (27
  sites) and **fresh** (39 sites, 830 items, collected after the rules were frozen).
- Each item labelled news or one of the five kinds by a model that saw no verdict of the rules, with a
  written guide. On the test set a second model of another family labelled the same items: the two
  agree on news / not news in 772 of 793 (97%) and on the exact kind in 750 of 793.
- The number that counts is the news wrongly set aside. An item missed costs one more row in the list;
  a story wrongly taken out costs the story.

## Results on sites the rules had never seen

| Set   | Set aside | Right    | News wrongly set aside |
| ----- | --------- | -------- | ---------------------- |
| test  | 63        | 62 (98%) | 1 of 642 (0.16%)       |
| fresh | 56        | 51 (91%) | 5 of 648 (0.77%)       |

The five errors on the fresh set were all tutorials ("guide"): opinion columns and calls to act on an
event. The rules now keep them as news. After that change the same sets give 1 of 648 on fresh and 0
on test, but they are no longer unseen.

A reviewer of another family then wrote 44 news headlines meant to deceive the rules; 21 were set
aside. The rules now leave 16 of those as news (someone after "como", the best films of a year, the
price of coffee, new rules for a lottery) without changing one answer on the 2,885 real headlines. The
other five stay as they are: two hide their subject ("this European country …") and three are how-to or
where-to-watch pages. All are in `examples.jsonl` or its shapes.

Reach on the fresh set, by kind: shop offers 23 of 34, tutorials 20 of 37, paid pieces 2 of 5. There
was almost no lottery on those sites; among 300 items set aside on the dev sites, all 34 lottery ones
were right.

## The label it replaces

The logistic regression of `research/feed-triage` (trained on 455 invented titles) marked 80 items of
the fresh set as "Clickbait": 28 were news and 1 was clickbait. On the test set, 79, with 38 news and
no clickbait. It is retired, with its weights.
