import { serve } from "@hono/node-server";
import { app } from "./app";
import { startDeletionSchedule } from "./lib/account-deletion";
import { startBankSchedule } from "./lib/bank/refresh";

serve({ fetch: app.fetch, port: 3001 });
startBankSchedule();
startDeletionSchedule();
