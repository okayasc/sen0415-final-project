-- Table for the CSV written by export-campus-readings.mjs, in Superset's "examples" database.
DROP TABLE IF EXISTS public.campus_readings;

CREATE TABLE public.campus_readings (
  time     timestamptz      NOT NULL,
  room     text             NOT NULL,
  building text             NOT NULL,
  metric   text             NOT NULL,
  unit     text             NOT NULL,
  value    double precision NOT NULL,
  anomaly  integer          NOT NULL
);

\copy public.campus_readings FROM '/tmp/campus_readings.csv' WITH (FORMAT csv, HEADER true)
