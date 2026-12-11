args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 4L) stop("Expected archive, start, end, and topic slugs")
script_dir <- dirname(sub("^--file=", "", grep("^--file=", commandArgs(), value = TRUE)))
source(file.path(script_dir, "build.R"))
batch <- read_batch(args[1L])
stopifnot(
  identical(sort(vapply(batch, "[[", character(1), "slug")), sort(args[-(1:3)])),
  all(vapply(batch, function(topic) identical(topic$dates, args[2:3]), logical(1)))
)
