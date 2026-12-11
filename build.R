#!/usr/bin/env Rscript

read_source_csv <- function(lines) {
  lines[1L] <- sub("^\ufeff", "", lines[1L])
  read.csv(text = lines, encoding = "UTF-8", colClasses = "character",
           check.names = FALSE, na.strings = NULL, row.names = NULL, fill = FALSE)
}

normalize <- function(text) tolower(gsub("[^a-zA-Z0-9]", "", text))
state_names <- sort(c(state.name, "District of Columbia"), method = "radix")
state_fips <- strsplit(paste(
  "01 02 04 05 06 08 09 10 11 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29",
  "30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56"
), " ", fixed = TRUE)[[1]]
roster <- setNames(c(state_fips, "N/A"), c(state_names, "United States"))

read_batch <- function(zip) {
  listing <- unzip(zip, list = TRUE)
  members <- listing$Name
  if (any(grepl("[/\\\\:]|^[.]", members)) || anyDuplicated(members)) stop("Unexpected archive paths: ", zip)
  read_member <- function(file) {
    conn <- unz(zip, file, open = "rb")
    on.exit(close(conn))
    content <- rawToChar(readBin(conn, "raw", n = listing$Length[match(file, members)]))
    Encoding(content) <- "UTF-8"
    strsplit(content, "\r?\n", perl = TRUE)[[1L]]
  }
  readme <- grep("^READ_ME.*\\.txt$", members, value = TRUE)
  if (length(readme) != 1L) stop("Expected one README in ", zip)
  doc <- trimws(read_member(readme))
  if (!identical(doc[which(doc == "JURISDICTIONS") + 2L], "All")) stop("Non-national export: ", zip)
  listed <- grep(" - [0-9]+ Rows?$", doc, value = TRUE)
  csvs <- grep("\\.csv$", members, value = TRUE)
  if (!length(listed) || length(listed) > 6L || length(csvs) != length(listed)) stop("Unexpected CSV list in ", zip)
  dates <- strsplit(sub("^Date Range: ", "", grep("^Date Range: ", doc, value = TRUE)), " - ", fixed = TRUE)[[1]]
  lapply(csvs, function(file) {
    parts <- strsplit(basename(file), "__", fixed = TRUE)[[1]]
    if (length(parts) != 5L) stop("Unexpected APIS CSV name: ", file)
    group <- parts[3L]
    slug <- parts[4L]
    labels <- sub(" - [0-9]+ Rows?$", "", listed)
    labels_only <- sub("^[^:]+: ", "", labels)
    idx <- which(normalize(labels_only) == normalize(slug))
    if (length(idx) != 1L) stop("Missing README topic for ", file)
    notes <- grep("^policy-topic-descriptive-materials.*\\.txt$", members, value = TRUE)
    notes <- notes[grepl(paste0("__", slug, "__"), notes, fixed = TRUE)]
    if (length(notes) != 1L) stop("Missing or ambiguous source notes: ", file)
    expected <- as.integer(sub("^.* - ([0-9]+) Rows?$", "\\1", listed[idx]))
    raw <- read_source_csv(read_member(file))
    if (nrow(raw) != expected || !expected) stop("Unexpected source row count in ", file)
    acquired <- as.Date(sub("^.*__(\\d{2}-\\d{2}-\\d{4})_.*$", "\\1", file, perl = TRUE), "%m-%d-%Y")
    if (is.na(acquired)) stop("Invalid APIS acquisition date: ", file)
    list(data = raw, group = group, slug = slug, category = sub(": .*$", "", labels[idx]),
         label = labels_only[idx], dates = dates, zip = basename(zip), file = basename(file),
         notes = basename(notes), readme = basename(readme), acquired = acquired)
  })
}

source_keys <- function(batch, topic) {
  raw <- batch$data
  fields <- c("Jurisdiction", "FIPS Code", "Date Range - Start", "Date Range - End", "Juris Note", "Row Note")
  if (!all(fields %in% names(raw)) || anyDuplicated(names(raw))) stop("Unexpected source headers: ", batch$file)
  keys <- data.frame(
    topic = topic$topic, jurisdiction = raw$Jurisdiction, fips = raw[["FIPS Code"]],
    jurisdiction_type = ifelse(raw$Jurisdiction == "United States", "federal", "state_or_dc"),
    start = as.Date(raw[["Date Range - Start"]], "%m/%d/%Y"),
    end = as.Date(raw[["Date Range - End"]], "%m/%d/%Y"),
    jurisdiction_note = raw[["Juris Note"]], row_note = raw[["Row Note"]],
    source_archive = batch$zip, source_file = batch$file, source_record = seq_len(nrow(raw)),
    source_readme = batch$readme, source_descriptive_file = batch$notes
  )
  if (anyNA(keys) || any(!keys$jurisdiction %in% names(roster)) ||
      any(keys$fips != unname(roster[keys$jurisdiction]))) {
    stop("Invalid jurisdiction, FIPS, or interval: ", batch$file)
  }
  keys$interval_valid <- keys$end >= keys$start
  list(keys = keys, policy = raw[setdiff(names(raw), fields)])
}

parallel_key <- function(policy) {
  range <- grep("Subtype Alcohol Content Range", names(policy), fixed = TRUE, value = TRUE)
  if (length(range)) return(range)
  intersect(c("Beverage Type", "Prohibition: Type of Behavior"), names(policy))
}

policy_state <- function(values, scope, parallel_rows) {
  values[] <- lapply(values, trimws)
  if (parallel_rows) {
    row_values <- apply(values, 1L, function(row) {
      fields <- nzchar(row)
      paste(paste0(names(row)[fields], " = ", encodeString(row[fields], quote = '"')), collapse = "; ")
    })
    return(list("Active coded provisions" = sort(unique(row_values), method = "radix")))
  }
  if (!length(scope)) return(as.list(values[1L, , drop = FALSE]))
  entries <- setdiff(names(values), scope)
  setNames(lapply(entries, function(field) {
    active <- nzchar(values[[field]])
    if (!any(active)) return("")
    key <- values[[scope]][active]
    sort(unique(paste0(ifelse(nzchar(key), paste0(key, " = "), ""), values[[field]][active])),
         method = "radix")
  }), entries)
}

compare_jurisdiction <- function(topic, jurisdiction, keys, values) {
  lo <- as.Date(topic$published_start)
  hi <- as.Date(topic$published_end)
  coverage <- data.frame(topic = topic$topic, jurisdiction = jurisdiction, fips = unname(roster[jurisdiction]),
    jurisdiction_type = if (jurisdiction == "United States") "federal" else "state_or_dc",
    published_start = lo, published_end = hi, observed_start = as.Date(NA), observed_end = as.Date(NA),
    source_records = nrow(keys), status = "no_source_rows", gap_periods = "",
    ambiguous_periods = "", invalid_source_records = paste(keys$source_record[!keys$interval_valid], collapse = " "),
    source_records_outside_window = sum(keys$start < lo | keys$end > hi),
    uncoded_boundaries = "")
  if (!nrow(keys)) {
    if (topic$category == "Alcohol Control Systems") coverage$status <- "outside_1998_control_system_cohort"
    if (topic$topic == "rts_bans_off_prem_sunday_sales") coverage$status <- "outside_1998_sunday_ban_cohort"
    return(list(coverage = coverage, changes = NULL))
  }
  within <- keys$interval_valid & keys$start <= hi & keys$end >= lo
  values <- values[within, , drop = FALSE]
  keys <- keys[within, , drop = FALSE]
  if (!nrow(keys)) {
    coverage$status <- "invalid_source_intervals"
    return(list(coverage = coverage, changes = NULL))
  }
  keys$start <- pmax(keys$start, lo)
  keys$end <- pmin(keys$end, hi)
  coverage$observed_start <- min(keys$start)
  coverage$observed_end <- max(keys$end)
  scope <- parallel_key(values)
  parallel_rows <- topic$topic %in% c("rts_bev_serv_train_related_prac", "udr_prohib_host_udr_parties",
                                       "udr_use_lose_drive_privileges", "pac_priority_treat")
  edges <- sort(unique(c(lo, hi + 1L, keys$start, keys$end + 1L)))
  events <- list()
  prev <- integer()
  prev_ok <- FALSE
  append_issue <- function(existing, issue) paste(c(existing[nzchar(existing)], issue), collapse = "; ")
  for (i in seq_len(length(edges) - 1L)) {
    day <- edges[i]
    rows <- which(keys$start <= day & keys$end >= day)
    period <- paste(day, edges[i + 1L] - 1L, sep = "/")
    slot <- if (length(scope)) trimws(values[[scope]][rows]) else rep("", length(rows))
    ok <- length(rows) > 0L && (parallel_rows || !anyDuplicated(slot))
    if (!length(rows)) coverage$gap_periods <- append_issue(coverage$gap_periods, period)
    if (length(rows) && !ok) coverage$ambiguous_periods <- append_issue(coverage$ambiguous_periods, period)
    if (prev_ok && ok) {
      before <- policy_state(values[prev, , drop = FALSE], scope, parallel_rows)
      after <- policy_state(values[rows, , drop = FALSE], scope, parallel_rows)
      changed <- names(before)[!mapply(identical, before, after)]
      if (length(changed)) {
        summarize <- function(state) paste(vapply(changed, function(field) {
          paste0(field, ": ", paste(encodeString(state[[field]], quote = '"'), collapse = ", "))
        }, character(1)), collapse = " | ")
        events[[length(events) + 1L]] <- data.frame(
          topic = topic$topic, jurisdiction = jurisdiction, fips = coverage$fips,
          jurisdiction_type = coverage$jurisdiction_type, effective_date = day,
          changed_fields = paste(changed, collapse = " | "), before = summarize(before), after = summarize(after),
          source_archive = keys$source_archive[1L], source_file = keys$source_file[1L],
          before_records = paste(keys$source_record[prev], collapse = " "),
          after_records = paste(keys$source_record[rows], collapse = " ")
        )
      } else if (!identical(prev, rows)) {
        coverage$uncoded_boundaries <- append_issue(coverage$uncoded_boundaries, as.character(day))
      }
    }
    prev <- rows
    prev_ok <- ok
  }
  coverage$status <- if (nzchar(coverage$gap_periods) || nzchar(coverage$ambiguous_periods) ||
                        nzchar(coverage$invalid_source_records)) {
    "observed_with_gaps_or_ambiguities"
  } else {
    "observed_full_window"
  }
  list(coverage = coverage, changes = do.call(rbind, events))
}

audit_digest <- function(keys) {
  bytes <- utf8ToInt(paste(sort(unique(keys), method = "radix"), collapse = "\n"))
  Reduce(function(value, byte) (value * 131 + byte) %% 4294967296, bytes, init = 0)
}

read_differing_keys <- function(file) {
  # Each key stores a two-digit base-36 jurisdiction index followed by a
  # three-digit base-36 day offset from 1968-01-01.
  encoded <- read.delim(file, sep = "|", header = FALSE, colClasses = "character")
  setNames(lapply(encoded[[2L]], function(row) {
    keys <- regmatches(row, gregexpr(".{5}", row))[[1L]]
    stopifnot(length(keys) * 5L == nchar(row))
    jurisdiction <- names(roster)[strtoi(substr(keys, 1L, 2L), base = 36) + 1L]
    date <- as.Date("1968-01-01") + strtoi(substr(keys, 3L, 5L), base = 36)
    stopifnot(!anyNA(jurisdiction), !anyNA(date))
    paste(jurisdiction, date, sep = "|")
  }), encoded[[1L]])
}

add_query_evidence <- function(events, catalog, official, different) {
  observed <- split(seq_len(nrow(events)), events$topic)
  events$query_url <- ""
  events$validation <- ifelse(startsWith(events$topic, "cpt_"), "derived_cannabis_history", "export_only")
  official_only <- list()
  for (i in seq_len(nrow(official))) {
    topic <- official$topic[i]
    indices <- observed[[topic]]
    keys <- if (length(indices)) paste(events$jurisdiction[indices], events$effective_date[indices], sep = "|") else character()
    expected <- different[[topic]]
    if (is.null(expected)) expected <- keys
    if (length(expected) != official$official_distinct_keys[i] ||
        audit_digest(expected) != official$official_digest[i]) {
      stop("The APIS query fixture does not reconcile for ", topic, ". Refresh the audit fixture for this snapshot.")
    }
    source_id <- catalog$source_id[match(topic, catalog$topic)]
    link <- paste0("https://alcoholpolicy.niaaa.nih.gov/policy-changes-at-a-glance?pt%5B",
                   source_id, "%5D=", topic)
    events$query_url[indices] <- link
    events$validation[indices[keys %in% expected]] <- "matched"
    missing <- setdiff(expected, keys)
    if (length(missing)) {
      jurisdictions <- sub("\\|.*$", "", missing)
      official_only[[topic]] <- data.frame(
        topic = topic, jurisdiction = jurisdictions, fips = unname(roster[jurisdictions]),
        jurisdiction_type = ifelse(jurisdictions == "United States", "federal", "state_or_dc"),
        effective_date = as.Date(sub("^.*\\|", "", missing)), changed_fields = "",
        before = "", after = "", source_archive = "", source_file = "", before_records = "",
        after_records = "", query_url = link, validation = "query_only"
      )
    }
  }
  combined <- rbind(events, do.call(rbind, official_only))
  combined[order(match(combined$topic, catalog$topic), combined$jurisdiction,
                 combined$effective_date, method = "radix"), ]
}

build <- function(input, output, seed_file) {
  seed <- read.delim(seed_file, sep = "|", colClasses = "character", check.names = FALSE)
  zips <- list.files(input, "\\.zip$", full.names = TRUE)
  exports <- unlist(lapply(zips, read_batch), recursive = FALSE)
  if (length(exports) != nrow(seed)) stop("Expected ", nrow(seed), " exports, found ", length(exports))
  catalog <- list()
  history <- list()
  changes <- list()
  coverage <- list()
  for (i in seq_len(nrow(seed))) {
    topic <- seed[i, ]
    expected_group <- if (startsWith(topic$topic, "pac_")) "pregnancy-and-alcohol" else
      if (startsWith(topic$topic, "pad_")) "pregnancy-and-drugs" else ""
    hits <- vapply(exports, function(x) {
      x$slug == topic$page_slug && (!nzchar(expected_group) || x$group == expected_group)
    }, logical(1))
    if (sum(hits) != 1L) stop("Expected exactly one export for ", topic$topic)
    batch <- exports[[which(hits)]]
    if (!identical(batch$dates, c(topic$published_start, topic$published_end))) {
      stop("Wrong date range for ", topic$topic)
    }
    parsed <- source_keys(batch, topic)
    records <- parsed$keys
    values <- parsed$policy
    family <- if (startsWith(topic$topic, "cpt_")) "cannabis" else "alcohol_menu"
    path <- if (family == "cannabis") "cannabis-policy-topics" else "apis-policy-topics"
    catalog[[i]] <- data.frame(topic, category = batch$category, label = batch$label, family = family,
      source_url = paste("https://alcoholpolicy.niaaa.nih.gov", path, topic$page_slug,
                         topic$source_id, "about-this-policy", sep = "/"),
      source_archive = batch$zip, source_file = batch$file,
      acquired_date = batch$acquired, source_records = nrow(records),
      source_jurisdictions = length(unique(records$jurisdiction)))
    history[[i]] <- do.call(rbind, lapply(names(values), function(variable) {
      data.frame(records, variable = variable, value = values[[variable]])
    }))
    jurisdictions <- c(state_names, intersect("United States", records$jurisdiction))
    results <- lapply(jurisdictions, function(jurisdiction) {
      rows <- records$jurisdiction == jurisdiction
      compare_jurisdiction(catalog[[i]], jurisdiction, records[rows, ], values[rows, , drop = FALSE])
    })
    changes[[i]] <- do.call(rbind, lapply(results, "[[", "changes"))
    coverage[[i]] <- do.call(rbind, lapply(results, "[[", "coverage"))
  }
  topics <- do.call(rbind, catalog)
  events <- do.call(rbind, changes)
  observed <- do.call(rbind, coverage)
  official <- read.delim(file.path(dirname(seed_file), "official-audit.tsv"), sep = "|")
  audit_rows <- match(topics$topic, official$topic)
  different <- read_differing_keys(file.path(dirname(seed_file), "official-differing-keys.tsv"))
  event_counts <- tabulate(match(events$topic, topics$topic), nrow(topics))
  event_digests <- vapply(topics$topic, function(topic) {
    matches <- events[events$topic == topic, ]
    if (!nrow(matches)) return(0)
    audit_digest(paste(matches$jurisdiction, matches$effective_date, sep = "|"))
  }, numeric(1))
  query_keys <- official$official_distinct_keys[audit_rows]
  query_digest <- official$official_digest[audit_rows]
  reconciled <- !is.na(query_keys) & query_keys == event_counts & query_digest == event_digests
  events <- add_query_evidence(events, topics, official, different)
  validation <- data.frame(topic = topics$topic,
    published_query_rows = official$official_rows[audit_rows],
    published_distinct_keys = query_keys, derived_change_keys = event_counts,
    official_digest = query_digest, derived_digest = unname(event_digests),
    reconciliation = ifelse(reconciled, "query_keys_match",
      ifelse(is.na(query_keys), "no_alcohol_query", "differences_flagged_in_change_log")),
    query_only = tabulate(match(events$topic[events$validation == "query_only"], topics$topic), nrow(topics)),
    export_only = tabulate(match(events$topic[events$validation == "export_only"], topics$topic), nrow(topics)),
    ambiguous_jurisdictions = tabulate(match(observed$topic[nzchar(observed$ambiguous_periods)], topics$topic), nrow(topics)),
    jurisdictions_with_gaps = tabulate(match(observed$topic[nzchar(observed$gap_periods)], topics$topic), nrow(topics)),
    jurisdictions_with_uncoded_boundaries = tabulate(match(observed$topic[nzchar(observed$uncoded_boundaries)],
                                                        topics$topic), nrow(topics)))
  dir.create(output, recursive = TRUE, showWarnings = FALSE)
  tables <- list(topic_catalog = topics, policy_history = do.call(rbind, history),
                 policy_changes = events, policy_coverage = observed, topic_validation = validation)
  for (table in names(tables)) {
    write.csv(tables[[table]], file.path(output, paste0(table, ".csv")),
              row.names = FALSE, na = "", fileEncoding = "UTF-8")
  }
}

if (sys.nframe() == 0L) {
  args <- commandArgs(trailingOnly = TRUE)
  if (length(args) != 3L) stop("Usage: Rscript build.R <zip-directory> <output-directory> <catalog-seed.tsv>")
  build(args[1L], args[2L], args[3L])
}
