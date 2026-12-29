-- Account deletion also clears any community mute or block.
create or replace function public.sportlab_delete_account(p_user uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  uses_webtheme boolean;
begin
  delete from sportlab_community_restrictions where user_id = p_user;
  delete from sportlab_community_reports where user_id = p_user;
  delete from sportlab_session_rsvps where user_id = p_user;
  delete from sportlab_group_sessions where user_id = p_user;
  delete from sportlab_group_posts where user_id = p_user;
  delete from sportlab_group_members where user_id = p_user;
  update sportlab_groups set created_by = null where created_by = p_user;
  delete from sportlab_friends where user_id = p_user or friend_id = p_user;
  delete from sportlab_agendas where user_id = p_user;
  delete from sportlab_push_subs where user_id = p_user;
  delete from sportlab_push_log where key like 'push:' || p_user::text || ':%';
  delete from sportlab_widget_tokens where user_id = p_user;
  delete from sportlab_coach_usage where user_id = p_user::text;
  delete from sportlab_email_log where user_id = p_user;
  delete from sportlab_daily_scores where user_id = p_user;
  delete from sportlab_plans where user_id = p_user;
  delete from sportlab_profiles where user_id = p_user;
  delete from sportlab_reviews where user_id = p_user;
  delete from sportlab_discipline_entitlements where user_id = p_user;
  delete from sportlab_discipline_purchases where user_id = p_user;
  delete from sportlab_accounts where user_id = p_user;
  select exists(select 1 from designs where user_id = p_user)
      or exists(select 1 from bookmarks where user_id = p_user)
      or exists(select 1 from purchases where user_id = p_user)
      or exists(select 1 from subscriptions where user_id = p_user)
      or exists(select 1 from payment_intents where user_id = p_user)
    into uses_webtheme;
  return not uses_webtheme;
end;
$function$;
