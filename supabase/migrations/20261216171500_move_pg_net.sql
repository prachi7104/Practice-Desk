-- pg_net registers itself in `public` unless told otherwise. Nothing depends on it yet.
drop extension if exists pg_net;
create extension pg_net with schema extensions;
