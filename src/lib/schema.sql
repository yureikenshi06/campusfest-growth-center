-- CampusFest Growth Center schema (PostgreSQL; runs on PGlite locally and Supabase in production)

CREATE TABLE IF NOT EXISTS owners (
  id text PRIMARY KEY,
  name text NOT NULL,
  role text,
  created_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaigns (
  id text PRIMARY KEY,
  name text NOT NULL,
  channel text NOT NULL,
  owner_id text REFERENCES owners(id) ON DELETE SET NULL,
  target_audience text,
  objective text,
  status text NOT NULL DEFAULT 'active',          -- planned | active | paused | stopped | completed
  planned_budget_inr numeric,                      -- optional; dataset has no per-campaign budget
  planned_start_at timestamp,
  planned_end_at timestamp,
  expected_showup numeric,                         -- prior used by the projection (share of confirmed who attend)
  max_spend_multiple numeric,                      -- optimiser ceiling vs current spend (assumption)
  min_spend_inr numeric,                           -- optimiser floor (assumption)
  notes text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS daily_activity (
  id text PRIMARY KEY,
  campaign_id text NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  activity_date date NOT NULL,
  impressions integer DEFAULT 0,
  clicks integer DEFAULT 0,
  reported_reach integer DEFAULT 0,
  lp_sessions integer DEFAULT 0,
  reg_starts integer DEFAULT 0,
  spend_inr numeric DEFAULT 0,
  platform text,
  source text DEFAULT 'dataset',                   -- dataset | manual
  note text
);
CREATE INDEX IF NOT EXISTS daily_activity_c ON daily_activity(campaign_id, activity_date);

CREATE TABLE IF NOT EXISTS people (
  id text PRIMARY KEY,
  name text,
  person_type text NOT NULL,                       -- external | internal | staff | test
  first_seen_at timestamp NOT NULL,
  first_touch_source text,
  first_campaign_id text,
  source text DEFAULT 'dataset'
);
CREATE INDEX IF NOT EXISTS people_type ON people(person_type);

CREATE TABLE IF NOT EXISTS interactions (
  id text PRIMARY KEY,
  person_id text NOT NULL,
  campaign_id text,
  occurred_at timestamp NOT NULL,
  event_type text NOT NULL
);
CREATE INDEX IF NOT EXISTS interactions_p ON interactions(person_id);

CREATE TABLE IF NOT EXISTS registrations (
  id text PRIMARY KEY,
  person_id text NOT NULL,
  campaign_id text,
  registered_at timestamp NOT NULL,
  source text DEFAULT 'dataset'
);

CREATE TABLE IF NOT EXISTS registration_history (
  id text PRIMARY KEY,
  registration_id text NOT NULL,
  person_id text NOT NULL,
  campaign_id text,
  effective_at timestamp NOT NULL,
  status text NOT NULL                             -- interested | confirmed | waitlisted | cancelled
);
CREATE INDEX IF NOT EXISTS rh_reg ON registration_history(registration_id, effective_at);

CREATE TABLE IF NOT EXISTS checkins (
  id text PRIMARY KEY,
  person_id text NOT NULL,
  registration_id text,
  campaign_id text,
  occurred_at timestamp NOT NULL,
  result text NOT NULL,                            -- admitted | denied | pending
  verification text NOT NULL,                      -- verified | unverified
  source text
);

CREATE TABLE IF NOT EXISTS target_versions (
  id serial PRIMARY KEY,
  name text NOT NULL,
  effective_at timestamp NOT NULL,
  identified_goal integer,
  registration_goal integer,
  attendee_goal integer,
  budget_inr numeric,
  origin text DEFAULT 'dataset',                   -- dataset | plan
  notes text
);

CREATE TABLE IF NOT EXISTS thresholds (
  id serial PRIMARY KEY,
  campaign_id text REFERENCES campaigns(id) ON DELETE CASCADE,  -- NULL = default for any campaign
  metric text NOT NULL,                            -- projected_cpa | cost_per_confirmed
  scale_at numeric NOT NULL,                       -- green if metric <= scale_at
  stop_at numeric NOT NULL,                        -- red if metric > stop_at; amber in between
  scale_action text,
  change_action text,
  stop_action text,
  note text
);

CREATE TABLE IF NOT EXISTS assumptions (
  key text PRIMARY KEY,
  value numeric,
  label text NOT NULL,
  kind text NOT NULL,                              -- data | assumption
  note text
);

CREATE TABLE IF NOT EXISTS tasks (
  id serial PRIMARY KEY,
  title text NOT NULL,
  description text,
  campaign_id text REFERENCES campaigns(id) ON DELETE SET NULL,
  owner_id text REFERENCES owners(id) ON DELETE SET NULL,
  due_date date,
  status text NOT NULL DEFAULT 'todo',             -- todo | in_progress | blocked | done
  priority text NOT NULL DEFAULT 'medium',         -- high | medium | low
  created_by text NOT NULL DEFAULT 'user',         -- user | ai (after confirmation)
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS change_log (
  id serial PRIMARY KEY,
  at timestamp DEFAULT now(),
  entity text NOT NULL,
  entity_id text,
  action text NOT NULL,
  summary text,
  detail jsonb
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id text PRIMARY KEY,
  contents jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_proposals (
  id text PRIMARY KEY,
  session_id text,
  kind text NOT NULL,                              -- create_task | update_task | update_campaign
  payload jsonb NOT NULL,
  rationale text,
  status text NOT NULL DEFAULT 'pending',          -- pending | confirmed | rejected
  result jsonb,
  created_at timestamp DEFAULT now(),
  resolved_at timestamp
);

CREATE TABLE IF NOT EXISTS event (
  id integer PRIMARY KEY DEFAULT 1,
  name text NOT NULL,
  history_start date NOT NULL,
  history_end date NOT NULL,
  starts_at timestamp NOT NULL,
  ends_at timestamp NOT NULL,
  timezone text,
  currency text
);
