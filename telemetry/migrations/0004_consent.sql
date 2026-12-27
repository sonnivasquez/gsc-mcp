-- Public receiver only, before opening. Legacy totals cannot be attributed
-- retroactively. Abort the migration rather than invent grants or discard data.
CREATE TABLE consent_preflight (empty INTEGER CHECK (empty=1));
INSERT INTO consent_preflight SELECT NOT EXISTS(SELECT 1 FROM seen)
  AND NOT EXISTS(SELECT 1 FROM totals);
DROP TABLE consent_preflight;

-- One declaration per live pseudonym. No raw ID, precise time or free text.
CREATE TABLE consents (
  k TEXT PRIMARY KEY,
  notice INTEGER NOT NULL CHECK(notice=6),
  language TEXT NOT NULL CHECK(language IN ('es','en')),
  action TEXT NOT NULL CHECK(action='opt_in'),
  accepted_day TEXT NOT NULL,
  received_day TEXT NOT NULL CHECK(received_day>=accepted_day)
) WITHOUT ROWID;

-- Only the first mark needs extra dimensions to reverse its two rollups.
-- Treat this link as personal data, including during access and recovery.
CREATE TABLE first_groups (
  k TEXT PRIMARY KEY,
  country TEXT NOT NULL,
  origin TEXT NOT NULL
) WITHOUT ROWID;

DROP TRIGGER count_once;
DROP VIEW intake;
CREATE VIEW intake AS SELECT NULL k, NULL metric, NULL period, NULL dimension,
  NULL day, NULL origin, NULL country, NULL notice, NULL language, NULL action,
  NULL accepted_day, NULL received_day WHERE 0;

-- statement
CREATE TRIGGER count_once INSTEAD OF INSERT ON intake
WHEN NOT EXISTS (SELECT 1 FROM suppressed WHERE k=NEW.k AND expires>NEW.received_day)
BEGIN
  -- A delayed purge must not turn a stale receipt into an active one.
  DELETE FROM seen WHERE NEW.notice IS NOT NULL AND k=NEW.k
    AND day<=date(NEW.received_day,'-90 days');
  SELECT CASE WHEN NEW.notice IS NULL AND NOT EXISTS(
    SELECT 1 FROM consents c JOIN seen s ON s.k=c.k
    WHERE c.k=NEW.k AND s.day>date(NEW.received_day,'-90 days')
  ) THEN RAISE(ABORT,'consent_required') END;

  SELECT CASE WHEN NEW.notice IS NOT NULL AND EXISTS(
    SELECT 1 FROM consents WHERE k=NEW.k AND
      (notice<>NEW.notice OR language<>NEW.language OR action<>NEW.action OR accepted_day<>NEW.accepted_day)
  ) THEN RAISE(ABORT,'consent_conflict') END;

  -- Ignore duplicate marks and ineligible activations without creating a receipt.
  SELECT CASE WHEN EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric=NEW.metric
      AND period=NEW.period AND dimension=NEW.dimension)
    OR (NEW.metric IN ('first_seen','activated_7d') AND EXISTS
      (SELECT 1 FROM seen WHERE k=NEW.k AND metric=NEW.metric))
    OR (NEW.metric='activated_7d' AND NOT (
      EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric='first_seen'
        AND eligible=1 AND period=NEW.period AND day BETWEEN date(NEW.day,'-6 days') AND NEW.day)
      AND EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric='active_day' AND day=NEW.day)
      AND NOT EXISTS (SELECT 1 FROM seen WHERE k=NEW.k AND metric='active_day' AND day<NEW.day)
    )) THEN RAISE(IGNORE) END;

  INSERT INTO consents SELECT NEW.k,NEW.notice,NEW.language,NEW.action,NEW.accepted_day,NEW.received_day
    WHERE NEW.notice IS NOT NULL ON CONFLICT(k) DO NOTHING;
  INSERT INTO seen(k,metric,period,dimension,day,eligible)
    VALUES(NEW.k,NEW.metric,NEW.period,NEW.dimension,NEW.day,
      NEW.metric='first_seen' AND NEW.origin='new');
  INSERT INTO first_groups SELECT NEW.k,NEW.country,NEW.origin WHERE NEW.metric='first_seen';

  INSERT INTO totals VALUES(NEW.metric,NEW.period,'base',NEW.dimension,1,NEW.day)
    ON CONFLICT DO UPDATE SET n=n+1,day=max(day,excluded.day);
  INSERT INTO totals SELECT NEW.metric,NEW.period,'country',NEW.country,1,NEW.day
    WHERE NEW.metric='first_seen'
    ON CONFLICT DO UPDATE SET n=n+1,day=max(day,excluded.day);
  INSERT INTO totals SELECT NEW.metric,NEW.period,'origin',NEW.origin,1,NEW.day
    WHERE NEW.metric='first_seen'
    ON CONFLICT DO UPDATE SET n=n+1,day=max(day,excluded.day);
END;

-- statement
CREATE TRIGGER rotate_consent AFTER UPDATE OF k ON seen WHEN OLD.k<>NEW.k
BEGIN
  UPDATE consents SET k=NEW.k WHERE k=OLD.k;
  UPDATE first_groups SET k=NEW.k WHERE k=OLD.k;
END;

-- statement
-- The same atomic reversal runs on withdrawal, daily expiry and reconciliation
-- of a quarantined restore. Only actually deleted marks change the totals.
CREATE TRIGGER retract_mark AFTER DELETE ON seen
BEGIN
  UPDATE totals SET n=n-1 WHERE metric=OLD.metric AND period=OLD.period
    AND series='base' AND label=OLD.dimension;
  DELETE FROM totals WHERE metric=OLD.metric AND period=OLD.period
    AND series='base' AND label=OLD.dimension AND n=0;
  DELETE FROM consents WHERE k=OLD.k AND NOT EXISTS (SELECT 1 FROM seen WHERE k=OLD.k);
END;

-- statement
CREATE TRIGGER retract_first AFTER DELETE ON seen WHEN OLD.metric='first_seen'
BEGIN
  UPDATE totals SET n=n-1 WHERE metric=OLD.metric AND period=OLD.period
    AND series='country' AND label=(SELECT country FROM first_groups WHERE k=OLD.k);
  UPDATE totals SET n=n-1 WHERE metric=OLD.metric AND period=OLD.period
    AND series='origin' AND label=(SELECT origin FROM first_groups WHERE k=OLD.k);
  DELETE FROM totals WHERE metric=OLD.metric AND period=OLD.period AND n=0;
  DELETE FROM first_groups WHERE k=OLD.k;
END;
