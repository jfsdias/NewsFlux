# Full article headlines · 2026-12-18

NF-FULL-HEADLINES. The owner requested complete headlines in article navigation. The previous and next buttons open stories, so the rule applies to both. A headline wraps at word boundaries and, for an unbroken token, anywhere. Type sizes and hyphenation stay unchanged.

| Selector                                                                                                               | Surface                                     | Previous limit                | Now                                          |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------- | -------------------------------------------- |
| `.card-title`, `.card-content-compact .card-title`                                                                     | Standard and compact cards                  | 2 / 3 lines                   | Natural height                               |
| `.list-entry-title`                                                                                                    | List                                        | Single line with ellipsis     | Natural height                               |
| `.row-card-title`, `.tile-card-title`                                                                                  | Column and Card                             | 3 lines, 5 on text-only tiles | Natural height                               |
| `.grid-card-title`                                                                                                     | Grid and editorial lead / pair              | 3 lines                       | Natural height                               |
| `.editorial-brief-title`                                                                                               | Editorial brief                             | 2 lines                       | Natural height                               |
| `.home-row .card-content-compact .card-title`, `.home-highlight-card .grid-card-title`, `.home-essentials-other-title` | Home rows, highlights and other sources     | 6 lines                       | Natural height                               |
| `.mag-lead-headline`, `.mag-secondary-headline`                                                                        | Catch up                                    | 2–3 / 2–5 lines               | Rows grow and the page can scroll vertically |
| `.article-end__title`, `.article-end__next-title`                                                                      | Reader neighbors and immersive next article | 3 / 2 lines                   | Natural height                               |

The primary Essentials link already wraps. Feed labels, metadata, excerpts and the desk heading retain truncation. Catch up measures excerpt space against the stage so the lead can size itself from its content.

The synthetic Playwright regression in `e2e/full-headlines.spec.js` covers 390×844, 467×669 and 1280×800. The initial phone run reproduced clipping in all four list layouts. The magazine checks include card bounds because an unclamped heading can still overflow its parent. No production changes.
