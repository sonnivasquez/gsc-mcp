-- Keep weekly activity counts, remove only the former geographic breakdown.
DELETE FROM totals WHERE series='country' AND metric='active_week';
DROP TRIGGER count_once;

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
    WHERE NEW.metric='first_seen'
    ON CONFLICT DO UPDATE SET n=n+1;
  INSERT INTO totals SELECT NEW.metric,NEW.period,'origin',NEW.origin,1,NEW.day
    WHERE NEW.metric='first_seen'
    ON CONFLICT DO UPDATE SET n=n+1;
END;
