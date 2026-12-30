-- No request bodies, coordinates, IPs or original installation IDs.
CREATE TABLE seen (
  k TEXT NOT NULL,
  metric TEXT NOT NULL,
  period TEXT NOT NULL,
  dimension TEXT NOT NULL,
  day TEXT NOT NULL,
  eligible INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(k,metric,period,dimension)
) WITHOUT ROWID;
CREATE UNIQUE INDEX once_per_identity ON seen(k,metric)
  WHERE metric IN ('first_seen','activated_7d');
CREATE INDEX seen_window ON seen(metric,day,k);
CREATE INDEX seen_age ON seen(day);

CREATE TABLE totals (
  metric TEXT NOT NULL,
  period TEXT NOT NULL,
  series TEXT NOT NULL,
  label TEXT NOT NULL,
  n INTEGER NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY(metric,period,series,label)
) WITHOUT ROWID;

-- Tombstones have no metric, period, platform or country.
CREATE TABLE suppressed (k TEXT PRIMARY KEY, expires TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX suppressed_age ON suppressed(expires);
CREATE TABLE coverage (day TEXT PRIMARY KEY, verified INTEGER NOT NULL CHECK(verified IN (0,1))) WITHOUT ROWID;
CREATE TABLE budget (day TEXT PRIMARY KEY, used INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE npm_windows (
  cutoff TEXT NOT NULL, version TEXT NOT NULL, downloads INTEGER NOT NULL CHECK(downloads >= 0),
  PRIMARY KEY(cutoff,version)
) WITHOUT ROWID;

-- A write-only view makes the geographic label transient. The insert and
-- all rollups run within one D1 batch. No application-side read/modify/write.
CREATE VIEW intake AS SELECT NULL k, NULL metric, NULL period, NULL dimension,
  NULL day, NULL origin, NULL country WHERE 0;

CREATE TRIGGER count_once INSTEAD OF INSERT ON intake
WHEN NOT EXISTS (SELECT 1 FROM suppressed WHERE k=NEW.k AND expires>NEW.day)
 AND NOT EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric=NEW.metric
   AND period=NEW.period AND dimension=NEW.dimension)
 AND (NEW.metric NOT IN ('first_seen','activated_7d')
   OR NOT EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric=NEW.metric))
 AND (NEW.metric <> 'activated_7d' OR (
   EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric='first_seen'
     AND eligible=1 AND period=NEW.period AND day BETWEEN date(NEW.day,'-6 days') AND NEW.day)
   AND EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric='active_day' AND day=NEW.day)
   AND NOT EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric='active_day' AND day<NEW.day)
 ))
BEGIN
  INSERT INTO seen(k,metric,period,dimension,day,eligible)
    VALUES(NEW.k,NEW.metric,NEW.period,NEW.dimension,NEW.day,
      NEW.metric='first_seen' AND NEW.origin='new');

  INSERT INTO totals VALUES(NEW.metric,NEW.period,'base',NEW.dimension,1,NEW.day)
    ON CONFLICT DO UPDATE SET n=n+1;
  INSERT INTO totals SELECT NEW.metric,NEW.period,'country',NEW.country,1,NEW.day
    WHERE NEW.metric IN ('first_seen','active_week')
    ON CONFLICT DO UPDATE SET n=n+1;
  INSERT INTO totals SELECT NEW.metric,NEW.period,'origin',NEW.origin,1,NEW.day
    WHERE NEW.metric='first_seen'
    ON CONFLICT DO UPDATE SET n=n+1;
END;
