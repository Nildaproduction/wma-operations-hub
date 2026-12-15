# LIVY Head of Operations — Gemini Vision + Voice (first integration)

**Status:** Code prepared on a development branch only. **Not deployed to the live app or Supabase**. The app can display the interface once the branch is deliberately released, but Gemini requests will fail clearly until the secure function and key are configured.

## Features in this iteration

- A new **LIVY Head of Operations** section in desktop navigation and the mobile LIVY AI tab.
- **Real Gemini text chat** through a Supabase Edge Function. The default prompt does **not** include raw operational records. A user may opt in to sending a small aggregate dashboard summary (counts only).
- **Vision:** screen capture via the browser's permission-gated `getDisplayMedia`, taking **one image frame**, immediately ending screen sharing; screenshot upload fallback; visible preview; separate button to send to Gemini.
- Image extraction produces a **reviewable draft**: artist name, release title and type, date, and tracklist. Unknown values remain empty or are flagged. Save requires explicit confirmation.
- On save, reuse matching artist and release records, create only missing records, avoid exact song-title duplicates under the same release, and mark new releases as **draft / not uploaded**.
- **Voice questions** using browser SpeechRecognition where available, and spoken Gemini responses using SpeechSynthesis. This is a press-to-speak experience, **not yet a full-duplex Gemini Live call**. Speech recognition can depend on the browser's service.
- No AI changes are applied to WMA without review. No song audio is downloaded or published.

## Activation checklist (only after explicit deployment approval)

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey), choosing an eligible **free-tier** project and confirming quota and billing settings.
2. In Supabase, open the WMA project associated with the current LIVY URL and configure **Edge Function secrets**:
   - `GEMINI_API_KEY` — the private Gemini API key, **never commit it to GitHub or paste it into the browser**.
   - `SUPABASE_PUBLISHABLE_KEY` — current project's public publishable key if the automatically supplied `SUPABASE_ANON_KEY` is not accepted by its Auth API.
   - Supabase normally provides `SUPABASE_URL` and `SUPABASE_ANON_KEY` automatically.
3. Deploy from the repository root using Supabase CLI (requires Supabase access and a project link):
   ```bash
   supabase login
   supabase link --project-ref YOUR_SUPABASE_PROJECT_REF
   supabase secrets set GEMINI_API_KEY=YOUR_PRIVATE_KEY
   supabase functions deploy livy-ai
   ```
   `supabase/config.toml` disables *platform-level* JWT checking because the function explicitly verifies the user's access token with `/auth/v1/user` for every request.
4. After the secure function responds to authenticated requests, approve and merge the frontend PR and install the resulting PWA update. Check cache version and `version.json` in the same release.
5. Test: login, chat, microphone permission, one-frame screen capture, image extraction, *manual* catalogue save, sync and duplicate handling.

## Privacy and free-tier constraints

- **Do not send confidential WMA files through free-tier Gemini.** Google's published free-tier terms allow submitted content to be used to improve products. Do not upload private artist contacts, royalty statements, unreleased contracts or confidential financial reports.
- Gemini's free tier has model-specific quotas and may be unavailable in a region or project. The function returns a clear error when the quota is reached; it does not switch to another model.
- A key on a billable Google project **can incur charges**; application code cannot by itself guarantee zero charges. Use a project without paid billing and monitor quotas.
- Photos/captures are temporary in the browser until cleared. They are sent to Gemini only after clicking **Analyse**; the image is not automatically saved to the WMA database.
- On a mobile browser without `getDisplayMedia`, use **Choose screenshot**. Microphone speech-recognition availability varies.
- Gemini extraction is imperfect. Visible information from screenshots is untrusted, so every field requires human verification. New release records are not proof of distribution.
- No WhatsApp integration is included in this stage. A future authorised WhatsApp Business connection may have fees and platform restrictions.

## Verification

Run the frontend and API unit tests:

```bash
node --check livy-ai-gemini.js
node tests/test_gemini_vision_voice.js
```

The test uses a mocked authenticated Supabase user and mocked Gemini response; it **does not** verify a live Google connection.

## Official references

- Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- Image inputs: https://ai.google.dev/gemini-api/docs/image-understanding
- Supabase Edge Functions authentication: https://supabase.com/docs/guides/functions/auth
- Supabase function secrets: https://supabase.com/docs/guides/functions/secrets
