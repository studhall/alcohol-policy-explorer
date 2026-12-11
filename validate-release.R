args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 3L) stop("Usage: Rscript validate-release.R <release-data> <rebuilt-data> <pilot-keys.csv>")
tables <- paste0(c("policy_history", "policy_changes", "policy_coverage", "topic_catalog",
                   "topic_validation"), ".csv")
files <- function(directory) file.path(directory, tables)
first <- files(args[1L])
second <- files(args[2L])
stopifnot(all(file.exists(c(first, second))),
          identical(unname(tools::md5sum(first)), unname(tools::md5sum(second))))

read_table <- function(path) read.csv(path, colClasses = "character", na.strings = NULL, encoding = "UTF-8")
history <- read_table(first[1L])
changes <- read_table(first[2L])
coverage <- read_table(first[3L])
catalog <- read_table(first[4L])
validation <- read_table(first[5L])
stopifnot(nrow(catalog) == 48L, sum(as.integer(catalog$source_records)) == 4099L,
          !anyDuplicated(changes[c("topic", "jurisdiction", "effective_date")]),
          all(table(coverage$topic[coverage$jurisdiction_type == "state_or_dc"]) == 51L),
          sum(coverage$status == "outside_1998_control_system_cohort") == 198L,
          sum(coverage$status == "outside_1998_sunday_ban_cohort") == 31L,
          sum(history$interval_valid == "FALSE") == 6L,
          sum(as.integer(validation$query_only)) == 6L, sum(as.integer(validation$export_only)) == 12L,
          all(vapply(history, function(column) all(validUTF8(column)), logical(1))))

pilot <- read_table(args[3L])
ids <- c(spirits_tax = "abt_distilled_spirits", spirits_retail_distribution = "acs_retail_dist_spirits",
         sunday_sales = "rts_bans_off_prem_sunday_sales")
pilot$topic <- unname(ids[pilot$topic])
key <- names(pilot)
reproduced <- subset(changes, topic %in% ids)[key]
stopifnot(nrow(reproduced) == 49L, nrow(merge(pilot, reproduced, by = key)) == 49L)

# First displayed Alaska interval from each live cannabis topic history.
cannabis_sample <- data.frame(
  topic = c("cpt_adv_restr", "cpt_cultivation_dist", "cpt_packaging_health_safe",
            "cpt_pricing", "cpt_retail_acc", "cpt_transport_restrict", "cpt_use_possession"),
  jurisdiction = "Alaska",
  start = c("2016-02-21", "2016-05-28", "2016-02-21", "2019-01-01", "2016-02-21",
            "2015-02-24", "2016-02-21"),
  end = "2025-01-01"
)
source_intervals <- unique(history[names(cannabis_sample)])
stopifnot(nrow(merge(cannabis_sample, source_intervals, by = names(cannabis_sample))) == 7L)

cat("Verified 48 topics, national coverage, 49 pilot keys, 18 query discrepancies, seven cannabis history spot-checks, and byte-identical CSVs.\n")
