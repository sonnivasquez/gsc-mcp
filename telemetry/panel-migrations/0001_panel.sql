-- Independent local archive for a single designated operator. No request data.
CREATE TABLE panel_events (
  view_id TEXT NOT NULL CHECK(length(view_id)=36),
  at_utc TEXT NOT NULL,
  actor TEXT NOT NULL CHECK(actor='owner'),
  action TEXT NOT NULL CHECK(action='dashboard.read'),
  result TEXT NOT NULL CHECK(result IN ('authorized','rendered','failed')),
  PRIMARY KEY(view_id,result)
) WITHOUT ROWID;
