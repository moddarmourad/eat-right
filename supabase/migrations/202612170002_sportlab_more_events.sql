-- More anonymous usage events: water logging, guided workout sessions and reminders.
alter table public.sportlab_events drop constraint if exists sportlab_events_event_check;
alter table public.sportlab_events add constraint sportlab_events_event_check check (
  event in (
    'app_open', 'workout_generated', 'food_search', 'food_logged', 'meal_generated',
    'macros_calculated', 'weight_logged', 'water_logged', 'session_started', 'reminders_set'
  )
);
