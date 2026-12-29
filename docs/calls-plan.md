# Calls section

Status: **phase 1 built** (migration `20261229040000_calls.sql`). Admin switch, departments and leads, staff access requests, dial pad (calls go through the staff member's own phone for now), manual call log, and missed call → call-back task are live. Live Airtel calling, webhooks and recordings (phases 2 and 4) wait for the Airtel API details.

Note: staff can belong to more than one department (table `call_department_members`), instead of a single `profiles.department_id`. The global switch is `call_settings.enabled`.

## What it does

- Our cloud phone line has an IVR menu:

  | Key | Department        |
  |-----|-------------------|
  | 1   | Programmes        |
  | 2   | Business Services |
  | 3   | Tech              |
  | 4   | Learning          |
  | 0   | Reception         |

- Every call is logged against the department the caller picked.
- **Admin** sees all calls, all departments.
- **Department lead** sees their own department's call log, missed calls and recordings.
- **Every missed call** automatically becomes a high-priority "Call back" task for that department's lead, plus an in-app alert.

## Who can see Calls (Admin switches it on)

Calls is **off for everyone by default**. Staff only see it after Admin enables them:

1. **Global switch.** Admin turns the Calls section on for the whole workspace (Admin → Settings). While it's off, nobody but Admin sees it.
2. **Per-person switch.** On Team Management, each staff member gets a "Calls access" toggle and a department picker. Only people with the toggle on see the Calls menu item.
3. **Department lead.** On the department settings, Admin picks one lead per department. The lead gets the call-back tasks.
4. **Optional: "Request Calls access".** Staff who want to handle calls tap a button and Admin approves or declines it, the same way user approvals work today.

This is enforced in the database (RLS on the call tables) and on the server, not only by hiding the menu. A staff member without access gets nothing back even if they call the API directly.

| Person                      | Sees Calls menu | Call logs              | Recordings             | Gets call-back tasks |
|-----------------------------|-----------------|------------------------|------------------------|----------------------|
| Admin                       | Yes             | All departments        | All                    | No (can reassign)    |
| Department lead (enabled)   | Yes             | Own department         | Own department         | Yes                  |
| Call handler (enabled)      | Yes             | Own department         | Only if Admin allows   | Only if reassigned   |
| Staff (not enabled)         | No              | None                   | None                   | No                   |

## Data (new tables, added by migration + rollback once approved)

- `departments`: name, `ivr_digit` (unique: 0–4), `lead_id` → profiles
- `profiles`: add `department_id`, `calls_enabled` (default **false**)
- `app_settings`: `calls_enabled_globally` (default **false**)
- `call_logs`: provider call id (unique, so the same event is never saved twice), direction, caller number, IVR digit, department, status (answered / missed / voicemail / abandoned), start/answer/end time, duration, answered by, recording reference, raw provider payload
- `tasks`: add optional `call_log_id`, so a call-back task links to its call
- `calls_access_requests` (optional): for the "Request access" flow

## How it plugs into the provider

```
Caller → Airtel line → IVR (1/2/3/4/0)
                         │
                         ▼
   Provider sends a call event (webhook) → POST /api/calls/webhook
                         │  1. check the provider's signature / secret
                         │  2. ignore duplicates (same call id)
                         │  3. map IVR digit → department
                         │  4. save to call_logs
                         │  5. if missed → create "Call back <number>" task for the lead + alert
                         ▼
             Calls page (Admin: all · lead: own department)
```

- **If the provider has no webhooks**, a scheduled job pulls the call records (CDR) from their API every few minutes instead. Same steps 2–5.
- **Recordings are never public.** The page asks our server, the server checks the viewer's permission, then streams the file from the provider (or gets a short-lived link). No recording URLs are stored in the browser.
- **Secrets** live only in Vercel environment variables, never in code or chat. Planned variable names: `CALLS_PROVIDER`, `CALLS_API_BASE_URL`, `CALLS_API_KEY`, `CALLS_API_SECRET`, `CALLS_WEBHOOK_SECRET`.
- **Testing** uses the provider's sandbox or test number, never real customer calls or real staff alerts.

## Missed call → call-back task rules

- Title: `Call back <caller number> (<department>)`
- Assigned to the department lead (Reception if the caller pressed nothing). High priority, due within 2 working hours.
- If the same number misses again before the task is done, update the existing task instead of creating a duplicate.
- If the call-back task is still open past its due time, alert Admin.

## Privacy and compliance

- Play a "this call may be recorded" message in the IVR (Nigeria Data Protection Act 2023).
- Set a recording retention period (e.g. 90 days), then delete automatically.
- Mask caller numbers for anyone who isn't the lead or Admin (optional).

## What we need from Airtel Business

Please collect these. **Don't paste keys or passwords in chat.** Put them straight into Vercel env vars, or send them to Admin privately.

1. The product name: cloud PBX / virtual number / SIP trunk? Who configures the IVR (them or us, via a portal)?
2. API documentation link, and whether a **sandbox / test number** exists.
3. **Webhooks**: can they push call events (call started / answered / ended / missed)? What fields do they send? Do they include the **IVR key pressed**?
4. How they **secure webhooks**: signature header, shared secret, or fixed IP addresses.
5. API **login method**: API key, OAuth, or IP whitelist.
6. **Call records (CDR)**: an endpoint to list calls by date, if there are no webhooks.
7. **Recordings**: how to fetch them (URL + auth?), file format, how long they keep them.
8. Rate limits, phone number format (+234…), time zone of timestamps.
9. A technical support contact.

If Airtel only offers a plain SIP trunk with no API, the usual setup is a cloud PBX service that sits on top of the Airtel trunk and provides the IVR, webhooks and recordings. We'd confirm that choice with you first.

## Build phases (each one needs your go-ahead)

1. Migration + rollback for the new tables; Admin switches (global, per-person, department lead). The Calls page shows "not connected yet".
2. Webhook (or polling) receiver + call log page.
3. Missed call → call-back task + alerts + overdue alert to Admin.
4. Recordings (permission-checked streaming).
5. Reports: calls per department, missed-call rate, call-back time.
