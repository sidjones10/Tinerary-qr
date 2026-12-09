-- Story 26: never invent a date or a time.
--
-- A trip sent before a date is chosen used to store today's date as a
-- placeholder (start_date was NOT NULL) and set date_tbd so pages could hide
-- it. Every screen that forgot to check the flag showed the placeholder as a
-- real date. The date columns are now nullable and "no date" is stored as no
-- date. date_tbd stays, and stays true for these rows, so older code keeps
-- working.
alter table itineraries alter column start_date drop not null;
alter table itineraries alter column end_date drop not null;

-- Stops on those undated trips were stamped with the moment they were saved.
-- The flow that made them has no time field, so no real time is lost.
update activities a
set start_time = null
from itineraries i
where a.itinerary_id = i.id
  and i.date_tbd
  and i.start_date is not null;

-- Then drop the placeholder dates themselves.
update itineraries
set start_date = null, end_date = null
where date_tbd and start_date is not null;
