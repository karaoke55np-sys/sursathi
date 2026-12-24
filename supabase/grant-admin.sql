-- Sign up in SurSathi and verify the user's email FIRST.
-- Replace the email below, then run in Supabase SQL Editor. Never run from the browser.
insert into public.admins(user_id)
select id from auth.users
where lower(email)=lower('REPLACE_WITH_YOUR_VERIFIED_EMAIL') and email_confirmed_at is not null
on conflict (user_id) do nothing;
-- Check with: select a.user_id, u.email from public.admins a join auth.users u on u.id=a.user_id;
