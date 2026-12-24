-- A separate D1, outside the statistics restore boundary. No credentials,
-- requests, raw IDs, audit references, metrics or location.
CREATE TABLE erasures (
  k TEXT PRIMARY KEY CHECK(
    instr(k,':') BETWEEN 3 AND 8 AND substr(k,1,1)='v'
    AND substr(k,2,1) BETWEEN '1' AND '9'
    AND substr(k,2,instr(k,':')-2) NOT GLOB '*[^0-9]*'
    AND length(k)=instr(k,':')+64 AND substr(k,-64) NOT GLOB '*[^0-9a-f]*'),
  expires TEXT NOT NULL CHECK(length(expires)=10 AND date(expires,'+0 days') IS expires)
) WITHOUT ROWID;
CREATE INDEX erasure_expiry ON erasures(expires);
