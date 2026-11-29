# CampusFest Growth Center

**Challenge A: Attendee growth.** Prepared by **Prakhar Singh (Roll no. 23B0018)** for the RISA Labs Growth APM assignment.

This is the command center for the strategy in `CampusFest_Growth_Strategy.pdf`. It has three parts:

1. **Dashboard.** It shows the full funnel, targets vs actuals with versioned targets and pacing, KPIs and rates per campaign, budget burn against plan, a projection of attendees, bottlenecks and a scale / change / stop flag for every campaign. A date picker rewinds every number to any day between 15 Jan and 20 Apr 2025.
2. **Manager.** You can create, edit, pause, stop and delete campaigns, edit spend by day or as a total, log funnel results, and manage tasks, owners, deadlines and status. Targets, thresholds and assumptions can be edited too. Every edit is saved to the database, recorded in a change log, and recomputes all analytics.
3. **AI growth analyst.** A Gemini chatbot embedded in the app (default model `gemini-3.5-flash-lite`, which answers in about 1 to 8 seconds on the free tier; full Flash took up to 90 seconds per step in testing). It answers by calling 19 tools that query the live database and do the maths in code. It handles follow-ups, says "The data can't answer this" when a field doesn't exist, and proposes tasks or campaign changes that are only applied when you press **Confirm**.

---

## Quick start (local, about 2 minutes)

Requirements: Node.js 20 or later.

```bash
npm install
cp .env.example .env.local      # then paste your Gemini key into GEMINI_API_KEY
npm run dev                     # open http://localhost:3000
```

No database setup is needed locally. With `DATABASE_URL` empty, the app runs **PGlite**, which is real PostgreSQL compiled to WebAssembly, and saves it in `./data/pglite`. The first request creates the schema and loads the dataset in a few seconds.

- **Gemini key:** go to [Google AI Studio](https://aistudio.google.com/apikey), choose "Create API key", and paste it into `.env.local`. The free tier is enough. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`, and falls back to `gemini-3.1-flash-lite` and then `gemini-3.5-flash` if a model is busy or retired. The dashboard and manager work without a key, and the chat panel tells you if the key is missing.
- **Reset to the original data:** `npm run seed -- --reset`. This deletes your edits.
- **Check the numbers:** `npm run verify` prints the campaign table, which should match the Day 1 analysis. `npm run test:chat-tools` runs every analyst tool without the LLM.

## Deploy (Supabase + Cloudflare Workers, both on free plans)

The app runs on Cloudflare Workers through [OpenNext](https://opennext.js.org/cloudflare), with Supabase Postgres as the database. On Workers, each request opens one database connection and closes it at the end, because Workers can't share a connection between requests. **On the first request to an empty database, the app creates the tables and loads the dataset itself.** `npm run cf:build` packs the seeded database into one static asset (`public/seed/snapshot.json`), which the Worker loads with a single fetch and five SQL statements, so the first request stays within the Workers subrequest and CPU limits. An advisory lock stops parallel first requests from loading the data twice.

1. **Supabase:** create a project. Click **Connect** (top bar) → **Transaction pooler**, copy the URI (port 6543) and put your database password into it. URL-encode special characters in the password, for example `&` becomes `%26` and `)` becomes `%29`. That URI is your `DATABASE_URL`.
2. **Cloudflare**, either way works:
   - **From the dashboard:** go to Workers & Pages → Create → Import a repository, and pick this repo. Set the build command to `npm run cf:build` and the deploy command to `npx opennextjs-cloudflare deploy`. Add `DATABASE_URL` and `GEMINI_API_KEY` as secrets under Settings → Variables and secrets, then deploy. Every later push to `main` redeploys.
   - **From a terminal:**
     ```bash
     npx wrangler login                       # or set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
     npx wrangler secret put DATABASE_URL
     npx wrangler secret put GEMINI_API_KEY
     npm run cf:deploy
     ```
3. Open `https://campusfest-growth-center.<your-subdomain>.workers.dev`. The first load takes a few seconds while it loads the data.
4. **Optional local check of the Workers build:** put `DATABASE_URL` and `GEMINI_API_KEY` into `.dev.vars` (it's git-ignored), then run `npm run cf:preview`. `DATABASE_URL=... npm run seed -- --reset` resets a database to the original data from your machine.

The same SQL runs on PGlite, local Postgres and Supabase, since all three are PostgreSQL. `src/lib/db.ts` is the only file that knows which one is in use. If you edit `src/lib/schema.sql`, run `npm run schema` to regenerate the embedded copy in `src/lib/schema.ts`.

---

## How the numbers are built

All metrics are computed in `src/lib/analytics.ts` on every request, from the raw (deduplicated) tables. Nothing is pre-aggregated, so an edit shows up everywhere immediately.

**Cleaning rules**, applied inside every query. These are the same rules as the Day 1 pandas script.

| Rule | Why |
|---|---|
| Import-retry copies are dropped by stable source ID at load (2 activity rows, 4 status rows, 20 check-in rows) | The dataset's Read me flags them |
| Only `person_type = 'external'` counts. 40 internal, 10 staff and 10 test people are excluded | All 40 internal people were tagged Organic Search and would inflate it |
| Registration status = the **latest** history version as of the snapshot | A status change isn't a new person |
| Attendee = **distinct** external person with an `admitted` **and** `verified` check-in | 3,250 valid rows collapse to 2,050 people |
| Every table is filtered to the end of the snapshot day | No future leakage. Rewinding to 14 Mar gives 1,506 registrations and 0 attendees |
| Joins use IDs only | 6 people share a display name |
| Attribution = the registration's campaign. Attendees without a registration are walk-ins | Walk-ins have no campaign, and that doesn't prove they cost nothing |

**Check against the Day 1 analysis at 20 Apr 2025:** 2,050 attendees (1,925 registered + 125 walk-ins), 2,800 registered, 2,500 confirmed, ₹2,74,000 spend, 77.0% show-up, ₹134 per attendee. CPA per attendee: Referrals ₹69, Organic ₹72, College ₹81, Community ₹97, Ambassadors ₹108, Paid Social ₹274, Creators ₹337. These match exactly.

**Key formulas**

- Show-up = attendees whose registration is confirmed ÷ confirmed.
- **Projected attendees** before the event = Σ over campaigns (confirmed × that campaign's expected show-up) + run-rate (average new registrations per day over the last 14 days × days to the event × registered→confirmed rate × blended show-up) + expected walk-ins (125). During the event it's the larger of attendees so far and the locked-in projection. After the event it's the actual.
- **Projected ₹ per attendee** = spend ÷ (confirmed × expected show-up). This is the Slide 3 decision metric. After the event the actual cost per attendee is used.
- **Pacing** = actual ÷ (goal × share of the time elapsed from 15 Jan to the event start). This assumes a linear plan, which is an assumption. The plan line steps up when a new target version takes effect, so the 15 Mar raise is visible.
- **Bottleneck** = for each campaign, the stages that are at least 10% below the all-campaign rate. The stage losing the most people against that benchmark is shown first.
- **Flags** come from stored, editable thresholds. A campaign is ▲ Scale if the metric is at or under the scale line, ■ Stop if it's over the stop line, and ◆ Change in between. The defaults come from Slide 3: Referrals scale at ≤ ₹70, College at ≤ ₹90, peer channels at ≤ ₹110, a ₹150 stop line, and Paid Social and Creators judged on ₹ per confirmed at ₹150. Each flag also shows the 14-day trend. A "stop" campaign whose cost fell more than 15% gets a "check the trend before cutting" note.

**Budget planner** (`src/lib/planner.ts`). This is a model, not data. For each campaign, attendees = current attendees × (new spend ÷ current spend)^β, with β = 0.6. Before the event, "current attendees" means projected attendees. The optimiser places each ₹1,000 where the next attendee is cheapest, within each campaign's floor and ceiling. The no-show push recovers about 35% of no-shows in every channel. On the original data it reproduces the deck: base **2,158**, stretch **2,802**, ₹107 per attendee.

## The AI analyst

`src/lib/chat/agent.ts` runs a Gemini function-calling loop. `src/lib/chat/tools.ts` defines the tools, and each one runs SQL plus TypeScript against the live database.

| Tool | Answers |
|---|---|
| `get_overview` | Totals, targets vs actuals and pacing, projection, leaks, plan flags. It can compare against any target version |
| `get_campaign_metrics` | All KPIs and rates for one or all campaigns, plus the all-campaign benchmark |
| `get_flags`, `get_bottlenecks` | Scale / change / stop with the rule and the action, and where each campaign leaks |
| `get_trend`, `compare_snapshots` | Weekly or daily series, and how metrics changed between two dates |
| `get_cohort_showup`, `get_attendance_by_day` | Show-up by registration month or week, and admits by festival day |
| `simulate_budget` | What-ifs ("move ₹30k from Paid Social to Referrals") and the optimiser |
| `calculate` | A safe arithmetic evaluator, so the model never does maths in its head |
| `list_campaigns`, `list_tasks`, `list_owners`, `get_assumptions_and_thresholds`, `get_recent_changes` | Execution state, and why numbers changed |
| `get_data_dictionary` | What exists and **what doesn't**, which drives "The data can't answer this" |
| `propose_task`, `propose_task_update`, `propose_campaign_change` | They write a pending proposal only. The UI shows a card, and the change is applied by `/api/proposals/:id` only when the user presses Confirm. Confirming twice does nothing the second time |

How the guardrails work:
- The system prompt requires every number to come from a tool result, with arithmetic done through `calculate`. Claims are labelled [Data], [Model] or [Assumption].
- The model can't change data. Only the Confirm button can.
- The full conversation is stored per session, including tool calls, tool results and Gemini thought signatures, so follow-ups like "and what about referrals?" work.
- Every reply shows which tools it used and with what arguments, under "Computed with N tool calls".
- After a confirmation, the next message tells the model what was confirmed.

## Data sources: fact vs assumption

| Item | Type | Source |
|---|---|---|
| All 2025 funnel, spend, status, check-in and target numbers | **Data** | `Attendee_Dataset.xlsx` (synthetic, provided) |
| Bengaluru Urban has 1,106 colleges, the most of any district | **Fact** | AISHE 2021-22 via PTI/Careers360 |
| BIEC: 5 halls, 77,200 m², listed for 15,000 standing | **Fact** | biec.in, Cvent |
| Expected show-up per campaign (prior) = its 2025 show-up | **Assumption** | Editable per campaign |
| β = 0.6, channel floors and ceilings, 35% no-show recovery, 200 walk-ins, 4,000 admits per day, ₹3L budget | **Assumption** | Editable on Plan & rules |
| Linear pacing for plan-to-date | **Assumption** | |
| Thresholds (₹70 / ₹90 / ₹110 / ₹150) | **Assumption**, anchored to 2025 data | Slide 3 |
| 2026 Base 2,150 / Stretch 2,800 target versions | **Model** output | Day 1 model, stored as target versions |

## Prioritisation framework

The ideas are ranked by RICE: (extra attendees × confidence) ÷ person-weeks. The ranking is 1) referral engine, 2) no-show push, 3) college group pass, 4) peer network, 5) day-of walk-ins. Broad paid social and creators were cut to retargeting plus one test. Each idea maps to a campaign threshold in the app, so the dashboard and the analyst apply the same scale / change / stop rules as Slide 3.

## Tools used

| Tool | Plan | Used for |
|---|---|---|
| Next.js 15, React 19, Recharts | Open source | App, API routes, charts |
| PGlite / Supabase Postgres | Open source / Free | Database |
| Google Gemini API (`gemini-3.5-flash-lite`) | Free tier | Chatbot |
| Cloudflare Workers + OpenNext | Free | Hosting |
| Python + pandas | Open source | Day 1 cleaning, and `scripts/prepare_seed.py` (xlsx to seed CSVs) |
| Claude (Anthropic) | | Pair-programming the app and the analysis. I reviewed the code and checked every reported number against the Day 1 script |

## Testing

See `TESTING.md` for the reviewer-style checklist: changed data, follow-ups, trick questions, and what should happen in each case. The automated checks are:

```bash
npm run verify             # analytics vs the Day 1 numbers
npm run test:chat-tools    # every tool, fuzzy-name safety, propose -> confirm -> idempotent
npx tsx scripts/test-agent-loop.ts   # Gemini loop with a stubbed API: tool call -> answer -> follow-up history
npx tsx scripts/live-chat-test.ts    # 12 real questions against Gemini (needs GEMINI_API_KEY): follow-ups, what-if, task proposal, trick questions
```

## Known limitations

- **The data is 2025 and synthetic.** The app treats it as the live campaign, which is why the seeded campaigns are "active". The 2026 targets are plans, and there's no 2026 activity yet.
- **Projected cost penalises late-converting channels early.** Rewinding to 14 Mar shows Referrals and College over the ₹150 line, even though they finished at ₹69 and ₹81. The 14-day trend note exists for this reason. The rule should only be applied after a campaign has matured (about 2 weeks).
- **Show-up priors come from 2025 outcomes.** When you rewind into 2025, the projection uses hindsight rates. For 2026 they're a fair prior.
- **The run-rate projection is linear.** It under-predicted the late surge: on 14 Mar it projected about 1,540, against an actual 2,050.
- **No per-campaign budgets in the dataset.** Planned budget is an optional field, and burn per campaign appears only once one is set.
- **"Log funnel results" creates synthetic people** (tagged `source = manual`), so new campaigns flow through the same rules. It's a simulation aid, not an import.
- **No authentication.** Anyone with the link can edit. Add Supabase Auth before using it with real data.
- **Free-tier Gemini has rate limits and variable speed.** The app times out after 30 seconds, retries, and falls back to another model. Flash-Lite is fast but reasons less carefully than full Flash, which is why the tools pre-compute summaries such as the best and worst cohorts. Answers depend on the model choosing tools well, but the numbers themselves always come from code.
