-- Single operational heartbeat, independent of installation and dashboard data.
CREATE TABLE retention_status (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  last_success TEXT,
  last_failure TEXT,
  CHECK (last_success IS NOT NULL OR last_failure IS NOT NULL)
);
