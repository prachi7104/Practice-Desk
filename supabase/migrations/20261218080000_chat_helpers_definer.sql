-- Every function in public and private is security definer with an empty search_path (tests/integration/database.test.ts).
-- These chat helpers have no execute grants, so only their owner and other definer functions can run them, as before.
alter function private.chat_snapshot(uuid, uuid, uuid) security definer;
alter function private.chat_scope(uuid, uuid, uuid) security definer;
alter function private.trim_chat() security definer;
alter function private.require_chat_snapshot(jsonb) security definer;
