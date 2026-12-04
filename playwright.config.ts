import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const testUrl = process.env.TAALPOST_TEST_URL || "http://127.0.0.1:3299";
export default defineConfig({
  testDir:"./tests/e2e",
  timeout:45000,
  expect:{timeout:12000},
  use:{baseURL:testUrl, trace:"retain-on-failure", screenshot:"only-on-failure"},
  ...(!process.env.TAALPOST_TEST_URL ? {webServer:{
    command:"npm run dev -- --port 3299",
    url:testUrl,
    env:{
      TAALPOST_E2E:"1",
      SUPABASE_URL:"",
      SUPABASE_ANON_KEY:"",
      SUPABASE_PUBLISHABLE_KEY:"",
      SUPABASE_SECRET_KEY:"",
      SUPABASE_SERVICE_ROLE_KEY:"",
      TAALPOST_PUBLIC_ORIGIN:"",
      TAALPOST_CAMPAIGN_WORKER:"0",
      TAALPOST_ENABLE_LIVE_CALLS:"false",
      TAALPOST_DB_PATH:join(mkdtempSync(join(tmpdir(),"taalpost-e2e-")),"workspace.sqlite"),
    },
    timeout:120000,
  }} : {}),
});
