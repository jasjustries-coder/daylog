-- Exact row count of every table in the app schemas plus the auth tables the backup carries.
-- Output: one "schema.table|count" line per table, sorted. Used by the weekly backup
-- (row-counts.txt) and by scripts/verify-restore.sh to compare a restore with its source.
select format('%I.%I', table_schema, table_name) as tbl,
       (xpath('/row/c/text()',
              query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name),
                           false, true, '')))[1]::text::bigint as n
from information_schema.tables
where table_type = 'BASE TABLE'
  and (table_schema in ('public', 'private')
       or (table_schema = 'auth' and table_name in ('users', 'identities')))
order by 1;
