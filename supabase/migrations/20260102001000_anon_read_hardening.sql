-- Defence in depth: the anon role (visitors who are not signed in) loses SELECT on tables that hold
-- private or staff-only data. Row-level security already returns nothing to anon on these tables;
-- this means a future policy mistake still cannot expose them to the public.
-- Kept readable by anon: profiles (public ones), stories, story_categories, story_comments,
-- story_recommends, posts, comments, likes, follows (public content and counts).
revoke select on table
  messages, members, conversations, notifications, audit_log, reports, appeals, bookmarks,
  reading_history, support_tickets, story_bookmarks, story_stats_daily, privacy_requests,
  app_events, role_permissions
from anon;

-- Personal recommendations read the caller's reading history: signed-in members only.
revoke execute on function recommended_stories(int) from public, anon;
grant execute on function recommended_stories(int) to authenticated;
