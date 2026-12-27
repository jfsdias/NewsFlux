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

## Learning from the reader's corrections

`src/utils/not-news/learn.js` was measured on the 2,885 labelled headlines of all 90 sites. One half of
each site stands for what a reader has already seen, and a share of the rules' mistakes in it is
corrected; the other half is what comes next. Each line is the mean of four splits.

| Corrections | Not news missed | News wrongly set aside | New answers: right / wrong, in all four splits |
| ----------- | --------------- | ---------------------- | ---------------------------------------------- |
| none        | 31.0%           | 0.60%                  |                                                |
| 25          | 30.5%           | 0.60%                  | 11 / 0                                         |
| 48          | 30.2%           | 0.60%                  | 17 / 1                                         |
| 92          | 28.8%           | 0.71%                  | 45 / 4                                         |
| 125         | 27.4%           | 0.79%                  | 72 / 7                                         |
| 160         | 25.9%           | 1.13%                  | 104 / 20                                       |

- The gain is real and small at first. It comes from the sources that mix a lot of filler with news,
  where the rules see nothing in the title and the section says it all. These sites give about 16 seen
  headlines each; a reader who stays with a few sources gives each one many more, which this does not
  measure.
- Without the stories left alone it would be harmful: the corrections by themselves set aside 5% to 15%
  of the news, and nearly all of it with no need for a similar correction.
- Tried and left out: rules made from single traits (little gain), a word model trained on other sites
  (28.8% missed, 0.77% of news), and a model over the title vectors of the story ranker (28.3% and
  0.74%), which needs a change in the server. The last one is the next step if this is not enough.

## The label it replaces

The logistic regression of `research/feed-triage` (trained on 455 invented titles) marked 80 items of
the fresh set as "Clickbait": 28 were news and 1 was clickbait. On the test set, 79, with 38 news and
no clickbait. It is retired, with its weights.
