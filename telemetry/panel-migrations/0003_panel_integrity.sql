-- References group requests using the same verified application assertion.
-- Existing records remain unattributed and must be reviewed separately.
ALTER TABLE panel_events ADD COLUMN session_ref TEXT;

-- statement
CREATE TRIGGER panel_append BEFORE INSERT ON panel_events
WHEN NEW.session_ref IS NULL OR length(NEW.session_ref)<>32
  OR NEW.session_ref GLOB '*[^0-9a-f]*'
  OR strftime('%Y-%m-%dT%H:%M:%fZ', NEW.at_utc) IS NOT NEW.at_utc
  OR EXISTS (SELECT 1 FROM panel_events WHERE view_id=NEW.view_id
             AND (result=NEW.result OR result<>'authorized'))
  OR (NEW.result<>'authorized' AND NOT EXISTS (
    SELECT 1 FROM panel_events WHERE view_id=NEW.view_id AND result='authorized'
      AND session_ref=NEW.session_ref AND at_utc<=NEW.at_utc))
BEGIN
  SELECT RAISE(ABORT,'Invalid panel event');
END;

-- statement
CREATE TRIGGER panel_no_update BEFORE UPDATE ON panel_events
BEGIN
  SELECT RAISE(ABORT,'Panel events are append-only');
END;

-- statement
CREATE TRIGGER panel_no_delete BEFORE DELETE ON panel_events
BEGIN
  SELECT RAISE(ABORT,'Panel events are append-only');
END;

-- statement
CREATE VIEW panel_audit_health AS
SELECT
  count(*) AS events,
  count(*) FILTER (WHERE session_ref IS NULL) AS unattributed,
  count(*) FILTER (WHERE result='failed') AS failures,
  count(*) FILTER (WHERE result='authorized' AND unixepoch(at_utc)<=unixepoch()-300
    AND NOT EXISTS (SELECT 1 FROM panel_events end_event
      WHERE end_event.view_id=event.view_id AND end_event.session_ref=event.session_ref
        AND end_event.result IN ('rendered','failed'))) AS incomplete
FROM panel_events event;
