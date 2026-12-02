SELECT pg_temp.ok(pg_temp.submit(12,1) = 1, 'RED observed: baseline admits Paket 2 regular submission');
SELECT pg_temp.ok(pg_temp.portfolio(12,1) = 1, 'RED observed: baseline admits Paket 2 portfolio');
SELECT pg_temp.ok(pg_temp.submit(12,1) = -1 AND pg_temp.portfolio(12,1) = -1,
  'RED expected failure: Paket 2 must not submit regular tasks or insert portfolio');
