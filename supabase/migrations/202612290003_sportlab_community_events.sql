-- Count community use (anonymous, like the other usage events).
alter table public.sportlab_events drop constraint if exists sportlab_events_event_check;
alter table public.sportlab_events add constraint sportlab_events_event_check check (
  event in (
    'app_open', 'workout_generated', 'food_search', 'food_logged', 'meal_generated',
    'macros_calculated', 'weight_logged', 'water_logged', 'session_started', 'reminders_set',
    'session_finished', 'friend_added', 'leaderboard_viewed', 'plan_created', 'meal_scanned',
    'coach_message', 'coach_action', 'site_visit', 'new_visitor', 'page_view', 'view_guide',
    'view_food_diary', 'invite_shared', 'group_created', 'group_joined', 'community_post', 'session_scheduled'
  )
);
