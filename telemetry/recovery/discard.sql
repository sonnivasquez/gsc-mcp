-- Only for an isolated restored copy whose deletion history is incomplete.
-- Keep the original current suppression ledger separate and authoritative.
DELETE FROM seen;
-- Also remove orphaned evidence if the restored snapshot is inconsistent.
DELETE FROM first_groups;
DELETE FROM consents;
DELETE FROM totals;
DELETE FROM coverage;
