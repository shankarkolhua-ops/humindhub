-- Aggregate, non-identifying counts for the public homepage.
create function public_stats() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'members', (select count(*) from profiles where status = 'active'),
    'stories', (select count(*) from stories where status = 'published'),
    'learning_posts', (select count(*) from posts where kind = 'learn' and not hidden),
    'environment_reports', (select count(*) from posts where kind = 'env' and not hidden),
    'environment_solved', (select count(*) from posts where kind = 'env' and status = 'solved' and not hidden),
    'discussions', (select count(*) from posts where kind = 'talk' and not hidden))
$$;
grant execute on function public_stats() to anon, authenticated;
