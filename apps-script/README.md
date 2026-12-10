# Email login codes from your Gmail (Google Apps Script)

`html/index.html` logs people in with a 6-digit code sent to their email. The code is created,
emailed and checked by `Code.gs`, a small free service that runs on Google's servers under **your**
Google account and sends from **your** Gmail. No Supabase, no paid service, about 10 minutes.

**Use the Gmail account you want login emails to come from**, e.g. `supporthumindhub@gmail.com`.
Every login email is sent from that address.

## 1. Create the script
1. Log in to that Gmail account, then open https://script.google.com.
2. Click **New project**. Click the title "Untitled project" and rename it `HumindHub OTP`.
3. Delete everything in the editor (`function myFunction() {}`), paste the whole of `apps-script/Code.gs`,
   and click the **Save** icon.

## 2. Publish it as a web app
1. Click **Deploy → New deployment**.
2. Click the gear next to "Select type" and choose **Web app**.
3. Set:
   - Description: `HumindHub OTP`
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Click **Deploy**, then **Authorize access** and pick your account.
5. Google shows "Google hasn't verified this app". This is normal for your own script: click **Advanced →
   Go to HumindHub OTP (unsafe) → Allow**. The permissions it asks for are to send email as you, and to manage
   your Gmail, which the privacy clean-up in step 4 uses to delete old login emails.
6. Copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.

Check it: open that URL in your browser. You should see `{"ok":true,"service":"HumindHub OTP",…}`.

## 3. Connect the website
Open `html/index.html` in a text editor. Near the bottom, replace:

```js
const OTP_ENDPOINT = 'PASTE-YOUR-APPS-SCRIPT-WEB-APP-URL-HERE';
```

with your URL, keeping the quotes. Save, then reload the page: **Email me a code** now sends a real email.

## 4. Turn on the privacy clean-up (once)
The Privacy Policy promises that login emails in your Gmail "Sent" folder are moved to the Bin after 30 days.
In the script editor, choose **installCleanup** in the function menu next to **Run**, click **Run**, and allow it.
This schedules a daily clean-up. You only do this once.

## Changing the script later
Edit and save, then **Deploy → Manage deployments → ✏️ (edit) → Version: New version → Deploy**.
This keeps the same URL, so the website needs no change.

## Limits to know
| Limit | Value | Where |
|---|---|---|
| Emails per day | about **100** with a free Gmail account (1,500 with Google Workspace) | Google |
| Codes per email address | 1 per minute, 5 per hour | `Code.gs` |
| Code lifetime | 10 minutes, one use, 5 wrong tries | `Code.gs` |
| Sending stops when | 5 emails of the daily quota are left | `Code.gs` |

100 emails a day is fine for testing and a small launch. For more users, move to Google Workspace or a
proper email service (e.g. Resend, Brevo, Amazon SES) behind the same two calls (`send`, `verify`).

## What this does and does not protect
- The code is never in the web page, so it cannot be read with developer tools. It is stored only as a salted
  hash, and the cache keys do not contain email addresses.
- Accounts and names are still stored only in each visitor's browser, and the page decides on its own to show
  the site after the service says "ok". Someone technical can skip the login on their own device. So the login
  proves a person controls an email address; it does not keep the page's text secret (anyone can read the HTML).
- Anyone can ask the service to email a code to any address, so someone could send unwanted code emails. The
  per-address limits and the daily cap stop this from becoming large. If it is abused, add a CAPTCHA.
