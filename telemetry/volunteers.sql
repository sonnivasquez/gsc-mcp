-- Apply only to the separate trial DB, after the normal schema.
-- Keep a spent seat through closure even if its owner erases their activity.
CREATE TABLE trial_seats (
  slot INTEGER PRIMARY KEY CHECK(slot IN (0,1)),
  k TEXT UNIQUE,
  ends INTEGER NOT NULL
);

-- This insert runs inside the same D1 batch as the counters. Check database
-- time too, including requests delayed in transit from the Worker.
-- A missing trigger leaves the view read-only and admission fails closed.
CREATE VIEW trial_admission AS SELECT slot,k,ends FROM trial_seats WHERE 0;
CREATE TRIGGER admit_trial INSTEAD OF INSERT ON trial_admission
BEGIN
  SELECT RAISE(ABORT,'trial_denied')
    WHERE unixepoch() < NEW.ends - 604800 OR unixepoch() >= NEW.ends
      OR EXISTS (SELECT 1 FROM suppressed WHERE k=NEW.k)
      OR EXISTS (SELECT 1 FROM trial_seats
        WHERE ends <> NEW.ends OR (slot=NEW.slot AND k IS NOT NEW.k)
          OR (slot<>NEW.slot AND k=NEW.k));
  INSERT INTO trial_seats(slot,k,ends) VALUES(NEW.slot,NEW.k,NEW.ends)
    ON CONFLICT(slot) DO NOTHING;
END;
