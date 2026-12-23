-- Only for an isolated restored copy whose deletion history is incomplete.
-- Keep the original current suppression ledger separate and authoritative.
DELETE FROM seen;
DELETE FROM totals;
DELETE FROM coverage;
