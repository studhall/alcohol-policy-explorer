# Alcohol Policy Explorer

[Open the explorer](https://econdavidhall.com/data/apis-policy-explorer/) · [Download the data and source exports](https://github.com/studhall/alcohol-policy-explorer/releases/tag/v0.1.0)

Source: National Institute on Alcohol Abuse and Alcoholism (NIAAA), Alcohol Policy Information System (APIS). Cite NIAAA APIS and identify this December 8, 2026 snapshot in derived work.

[Weekly reviewer and pilot ledger](reviewer/README.md)

## National APIS alcohol policy data, version 0.1.0

This release combines 48 selectable topics from the December 8, 2026 export menu. Forty-one topics appear under APIS Policy Topics, including Pregnancy and Drugs, and seven appear under Cannabis Policy Topics. The table of coverage has a record for every state and D.C. for every topic, plus federal rows as supplied by APIS. The separate COVID-19 collection is outside this release. The published windows vary by topic.

The 12 original source archives contain 4,099 CSV records. The change table contains 1,339 distinct jurisdiction, topic, and date keys. Of those, 974 appear in both the interval-derived data and the APIS alcohol change query, 12 appear only in the exports, six appear only in the query, and 347 are derived from the cannabis histories. The alcohol query has 1,004 displayed rows and 980 distinct keys. Several displayed rows share a jurisdiction, topic, and date.

## Install and use

~~~r
install.packages("https://github.com/studhall/alcohol-policy-explorer/releases/download/v0.1.0/apispolicy_0.1.0.tar.gz", repos = NULL, type = "source")
library(apispolicy)

catalog <- apis_catalog()
alcohol_topics <- catalog$topic[catalog$family == "alcohol_menu"]

# National screen. Substitute the FIPS codes for your own donor pool.
donor_fips <- setdiff(unique(apis_read("coverage")$fips), "N/A")
events <- apis_read("changes", alcohol_topics, donor_fips, "2009-01-01", "2014-12-31")
coverage <- apis_read("coverage", alcohol_topics, donor_fips, "2009-01-01", "2014-12-31")
table(events$validation)
table(coverage$status)
~~~

Filter the validation field to **matched** and **query_only** to reproduce the distinct keys in the official alcohol query. Review **export_only** dates and their source evidence in a donor-pool screen. An empty event result can reflect no coded change, a jurisdiction outside the source cohort, or a date outside the published window. Check the coverage table before interpreting it.

## Data dictionary

| File | Unit and interpretation |
| --- | --- |
| topic_catalog.csv | One row per APIS option, with source ID, topic ID, label, category, published coverage, URL, acquisition date, and archive. |
| policy_history.csv | One row per source CSV record and policy variable. Start and end are original, inclusive dates. Values and notes retain the export's spelling and blanks. The source record number starts at 1 after the CSV header. |
| policy_changes.csv | One row per jurisdiction, topic, and change date. Derived events compare coded provisions active on adjacent days inside the published window and point to the original before-and-after records. Query-only rows carry the official date and link, with empty before-and-after fields. |
| policy_coverage.csv | One row per topic and jurisdiction, with published bounds, observed in-window bounds, and status. Gap and overlap periods are inclusive. An uncoded boundary marks an interval boundary at which the compared coded values did not change. |
| topic_validation.csv | One row per topic, with counts from each source, distinct-key reconciliation, and coverage exceptions. The alcohol-query comparison uses sorted jurisdiction and date keys. The seven cannabis topics have spot-checks against their topic histories. |

Keep FIPS codes as text to preserve leading zeros and federal N/A identifiers. APIS restricts its control-systems exports to 18 states in its 1998 control-system cohort and Sunday sales to 20 states in its 1998 Sunday-ban cohort. Coverage flags those boundaries. The history preserves the original dates for cannabis-pricing rows that begin before the published 2012 start, and change derivation uses the published window. Two Alabama retail-wine records have reversed dates. The history flags both as invalid, and event derivation excludes them. Conflicting overlaps remain visible in coverage.

## Rebuild and verify

Extract apis-data-0.1.0.zip and apis-source-exports-0.1.0.zip alongside the release tools. The source ZIP contains the 12 original APIS ZIPs and their SHA-256 manifest. Use R and the pinned December 2026 catalog and query fixtures to rebuild.

~~~text
node fetch-apis.mjs raw --verify-only
Rscript --vanilla build.R raw rebuilt catalog-seed.tsv
Rscript --vanilla validate-release.R data rebuilt pilot-keys.csv
~~~

The package passed R CMD check with the no-manual and no-build-vignettes options. The checks reproduced all 49 pilot keys, confirmed one Alaska interval per cannabis topic against the live histories, and produced byte-identical CSVs. The archive check reported an intentionally missing batch and produced the original manifest after it was restored.

## Refresh the archive

The optional Playwright downloader requires Node.js 22+, R on the path or the RSCRIPT environment variable, and Chromium. It checks the live dropdown, processes at most six topics per request, and validates each APIS README and its CSV records before saving a batch. Keep verified archives in place to resume.

~~~text
npm ci
npx playwright install chromium
node fetch-apis.mjs raw
~~~

The APIS form returned HTTP 403 to the standalone Playwright browser in the build environment. The in-app browser completed all 12 exports. For the manual route, use the APIS form with all variables, all jurisdictions, the dates and topics listed for each batch in raw/batch-manifest.json, and **Separate Files**. Save each official ZIP with its corresponding batch filename and run archive verification. A later APIS vintage needs a fresh catalog, query audit, and release version. [APIS download form](https://alcoholpolicy.niaaa.nih.gov/policy-topics/download-policy-topic-data) · [APIS change query](https://alcoholpolicy.niaaa.nih.gov/policy-changes-at-a-glance)


