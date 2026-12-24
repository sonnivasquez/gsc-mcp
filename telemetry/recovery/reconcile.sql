-- Quarantined copy only. First merge the complete, current suppression ledger
-- for every writer key. Keep the longest expiry for each key. If the history
-- cannot be verified, use discard.sql instead. Run both statements in one batch.
INSERT INTO coverage(day,verified)
  SELECT DISTINCT day,0 FROM seen WHERE k IN (SELECT k FROM suppressed)
  ON CONFLICT(day) DO UPDATE SET verified=0;
DELETE FROM seen WHERE k IN (SELECT k FROM suppressed);
