# Weekly Alcohol Policy Explorer reviewer

The reviewer keeps a versioned ledger of APIS records by state FIPS, topic ID, and effective date. A successful first pass records a disposition for each case as **verified link**, **needs source**, or **conflicting evidence**. Verified proposals still require approval for the explorer. See [the pilot ledger](ledger.json) and [the two approved I‑1183 links](approved-laws.json).

## Run on demand

From the data repository, use Node.js 22 or later.

```sh
node reviewer/run.mjs --probe
node reviewer/run.mjs --probe --proposals path/to/proposals.json
node reviewer/verify.mjs
```

Use the `next` list in the first report to select no more than five records. The pilot order is Washington, Idaho, then Oregon, oldest first within each state. Use the APIS date to search for candidates. Compare APIS before-and-after values with the specific provision in the enrolled bill, administrative rule, or official session law. Record the instrument ID, sections, official links, and sourced signing, effective, and implementation dates as available. See [the first review batch](manual/01.json) for the proposal fields.

When every pilot record has a disposition, take up to five unresolved cases per run. Work through the backlog oldest first within each state and record attempts in the weekly digest so later cases get a turn. Submit materially revised proposals with `--recheck --proposals path/to/proposals.json`. Replaying the same proposals leaves the ledger unchanged. Keep further states or years outside the pilot until its results are reviewed.

The I‑1183 pilot counted two APIS links as one initiative. The state records voter approval on November 8, 2011, legal effect on December 8, 2011, and the start of private retail sales on June 1, 2012. The first five manual batches cover all 22 pilot records. Twelve have proposed verified links, eight need sources, and two have conflicting evidence. [Washington session law](https://lawfilesext.leg.wa.gov/biennium/2011-12/Htm/Initiatives/Initiatives/INITIATIVE%201183.SL.htm) · [Liquor Control Board annual report](https://lcb.wa.gov/sites/default/files/publications/annual_report/FY2012-annual-report-final-web.pdf#page=4)

## APIS freshness

Compare the live menu, coverage table, and published change counts with [the pinned comparison data](apis-baseline.json). If the automated fetch cannot parse all three, check the download page’s coverage dialog and the official change-count report in a browser. Pass any independently captured complete section through `--observation path/to/observation.json`. The observation uses the corresponding `topics`, `windows`, and `queryCounts` maps from the baseline schema, plus `checked_at` and optional `detail`. Omit sections you could not read. An observed difference yields **possible update**. Incomplete access without a confirmed difference yields **source unavailable**.

When a possible update appears, record the affected topics and open a separate validation task. Compare new and pinned export intervals, distinct change keys, coverage exceptions, and change-query discrepancies. Update the published release, its checksums, and the dashboard's snapshot and download URL together after validation. Keep the existing version available. [APIS downloads](https://alcoholpolicy.niaaa.nih.gov/policy-topics/download-policy-topic-data) · [APIS changes](https://alcoholpolicy.niaaa.nih.gov/policy-changes-at-a-glance)

## Monthly literature and approval

On the first Friday of each month, search PubMed and relevant economics indexes for recent studies on tracked policies. Compare candidates against the [I‑1183 seed studies](literature-seed.json), prior digests, and the public group. Use `--monthly --literature path/to/candidates.json` to deduplicate DOI and PMID against the seeds. Supply canonical publication links, APIS topic IDs, and law IDs where the study names or identifies the law. Keep proposed tags and article additions in the digest for approval.

After approval and addition to Zotero, enter each item's public key and approved topic and law IDs in [the Zotero registry](approved-zotero.json). Then generate the static metadata and render the academic site. Zotero errors preserve the last successful cache. A confirmed removal from the group clears the corresponding result on next sync. The existing site has a library link for views without approved items. [Alcohol Policy Zotero group](https://www.zotero.org/groups/6797503/alcohol_policy/library)

```sh
node reviewer/build-law-links.mjs ../academicsite/data/apis-policy-explorer/legislation.mjs
node reviewer/sync-zotero.mjs ../academicsite/data/apis-policy-explorer/data/research.json
```

Only approved keys listed in `approved-laws.json` reach the bill view. Add a new approval there after confirming its ledger entry, instrument, source, and display text. The website is served from the separate [academic site repository](https://github.com/studhall/academicsite).
