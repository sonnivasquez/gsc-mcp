-- General receiver only. The pilot and closed maintenance do not need this
-- migration. Stage a reference in the same transaction as each suppression.
CREATE TABLE pending_erasure (
  k TEXT PRIMARY KEY REFERENCES suppressed(k) ON DELETE CASCADE
) WITHOUT ROWID;
INSERT INTO pending_erasure SELECT k FROM suppressed;
-- A failed initial audit append would otherwise leave no evidence.
CREATE TABLE audit_fault (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  last_failure TEXT NOT NULL
);

-- statement
CREATE TRIGGER queue_erasure AFTER INSERT ON suppressed
BEGIN
  INSERT INTO pending_erasure VALUES(NEW.k) ON CONFLICT(k) DO NOTHING;
END;

-- statement
CREATE TRIGGER queue_extended_erasure AFTER UPDATE OF expires ON suppressed
WHEN NEW.expires>OLD.expires
BEGIN
  INSERT INTO pending_erasure VALUES(NEW.k) ON CONFLICT(k) DO NOTHING;
END;
