-- mod_report_queue failed on every call: inside a RETURNS TABLE function the output column
-- "status" is also a variable, so the unqualified "status" in the stories subquery was ambiguous.
create or replace function mod_report_queue(p_status text default 'open', p_limit int default 50) returns table (
  id uuid, target_type text, target_id uuid, category text, reason text, evidence_url text, status text,
  created_at timestamptz, reporter text, target_username text, target_user_id uuid,
  content_title text, content_excerpt text, content_hidden boolean, reports_on_target bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_perm('reports.review');
  return query
  select r.id, r.target_type, r.target_id, r.category, r.reason, r.evidence_url, r.status, r.created_at,
         rp.username, tp.username, r.target_user_id,
         case r.target_type when 'post' then (select p.title from posts p where p.id = r.target_id)
                            when 'story' then (select s.title from stories s where s.id = r.target_id)
                            when 'profile' then tp.name else null end,
         left(case r.target_type when 'post' then (select p.body from posts p where p.id = r.target_id)
                            when 'comment' then (select c.body from comments c where c.id = r.target_id)
                            when 'story' then (select s.excerpt from stories s where s.id = r.target_id)
                            when 'story_comment' then (select sc.body from story_comments sc where sc.id = r.target_id)
                            when 'profile' then tp.bio end, 400),
         case r.target_type when 'post' then (select p.hidden from posts p where p.id = r.target_id)
                            when 'comment' then (select c.hidden from comments c where c.id = r.target_id)
                            when 'story' then (select s.status = 'removed' from stories s where s.id = r.target_id)
                            when 'story_comment' then (select sc.hidden from story_comments sc where sc.id = r.target_id)
                            else null end,
         (select count(*) from reports r2 where r2.target_type = r.target_type and r2.target_id = r.target_id)
    from reports r
    left join profiles rp on rp.id = r.reporter_id
    left join profiles tp on tp.id = r.target_user_id
   where p_status is null or r.status = p_status
   order by r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke execute on function mod_report_queue(text, int) from public, anon;
grant execute on function mod_report_queue(text, int) to authenticated;
