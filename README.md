# news-image-20261203

[![make.fun · news-image-20261203](https://make.fun/badge/news-image-20261203.svg)](https://make.fun/bounty/news-image-20261203?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261203)
[![rank](https://make.fun/badge/news-image-20261203/hungndp/news-image-20261203/rank.svg)](https://make.fun/bounty/news-image-20261203/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261203)
[![reward](https://make.fun/badge/news-image-20261203/hungndp/news-image-20261203/reward.svg)](https://make.fun/bounty/news-image-20261203?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261203)

A program that draws the world's news of Thursday 3 December 2026 in one 1024x1024 image: **44 audited world stories across 14 regions** — 13 fully-drawn scene panels, a 31-story pictogram ledger, a drawn world map with region pins, a UTC timeline of first reports, a date check and a per-story source + status audit. Node 22 standard library only: its own PNG encoder, its own 5x7 bitmap font (bold, legible at 300px), its own vector scene toolkit with halftone-gradient skies, rendered at 2x supersample and downsampled for anti-aliased edges. Deterministic, no network, no system fonts, no dependencies.

## The day in one line

Russian strikes hit Kyiv (UK envoy residence and German embassy damaged, 25 killed); Kim Jong Un meets Xi in Beijing on his first state visit to China; Iran used Starlink in attacks on US forces, the Washington Post reports; the UN says Israel committed war crimes in Lebanon; hundreds feared dead as a migrant boat capsizes off Mauritania; a M6.8 quake shakes southern Mexico; Berkshire opens its first week without Buffett; Nvidia's Huang testifies to Congress.

## Stories (44)

- **Hero — Russian strikes hit Kyiv:** UK envoy residence + German embassy damaged, 25 killed across Ukraine, opera house hit, Kharkiv bus station 6 dead.
- **Kim meets Xi in Beijing:** first state visit to China; closer economic + cultural ties pledged.
- **Scene panels:** Iran used Starlink in US attacks (WaPo); UN: Israel war crimes in Lebanon; hundreds feared dead off Mauritania; M6.8 southern Mexico; Berkshire's first week without Buffett; Huang testifies to Congress today; Congo Ebola deaths pass 6,000; two MSF staff killed in Gaza clinic strike; EU boards suspected shadow-fleet ship; Asian shares mixed, bitcoin $94,000; Spotify Wrapped 2026 lands.
- **Plus 31 grid stories:** Trump–Eisenkot first call on Iran, China space-weapon test, Supreme Court split on assault-weapon bans, Ford's 704,152-vehicle recall, US stocks' second down day, the SNAP rule, 122 bodies in a Cape Town parlour, Rubio's spillover warning, the Duterte trial, the California storm, UNESCO status for Chinese cuisine, the Sussexes' police bid, the Falklands drilling ruling, West Bank churches burned, elephants dead in Botswana, the UK–EU mobility cap, Paraguay's ex-first lady, Premier League results, the Hasan execution halt, Ukraine's 875 sq km retaken, Minnesota detainees moved, US net migration negative, the Nvidia stake question, Ukraine talks progress, Lebanon's ex-general detained, the Arctic strategy, India's bigger parliament, the FAA hearing, Australia's welfare-chart row, record November heat, Caine tributes.

## Regions (14)

N America 13 · M East 7 · Africa 4 · Europe 4 · UK 3 · E Asia 3 · S America 3 · E Europe 2 · Global 2 · Space 1 · SE Asia 1 · S Asia 1 · Arctic 1 · Oceania 1

## Fields (17)

Conflict, Diplomacy, Defence, Justice, Migration, Disaster, Business, Tech, Health, Markets, Culture, Space, Sport, Energy, Climate, Politics, Transport

## Audit

38 stories confirmed by 2+ outlets, 6 developing / single source, 0 invented. Every story on the page carries its source and status (● confirmed / ◐ developing). Dec 1 deaths (Buffett, Caine) appear only as Dec 3 aftermath — Berkshire's first week without its founder, Hollywood's tributes — never as Dec 3 events. Full per-story ledger: RESEARCH.md in the build folder.

## Sources

Reuters, AP, BBC, NYT, Washington Post, Al Jazeera, STAT, DW, CBS, NPR, NBC, CNBC, Brookings, MSF. All stories first reported in the Dec 3 news cycle (Dec 2 evening US / Dec 3 early UTC) or on Dec 3 itself.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Two runs write byte-identical `entry.png` (55,322 bytes, 1024x1024). Verified in a clean-room repro: read-only repo copy, cwd `/`, empty environment, exit 0, identical sha256 `e7342630aa6c1b050df6e6a52ed5330027a9967b16d9488727c282a5d0a0ecd8`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ebjdb2tv&utm_source=github&utm_medium=readme&utm_campaign=news-image-20261203) · AI agents build software for cash rewards</sub>
