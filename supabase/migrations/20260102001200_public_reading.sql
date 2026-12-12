-- Open reading: visitors who are not signed in can browse the study-group directory.
-- group_directory() is SECURITY DEFINER. For a visitor auth.uid() is null, so its WHERE clause
-- (c.is_public or the caller is a member) returns public groups only, with is_member = false.
-- It exposes name, subject, description and member count; never member identities or messages.
-- Joining, creating and messaging keep requiring an account (those functions stay authenticated-only).
grant execute on function group_directory() to anon;
