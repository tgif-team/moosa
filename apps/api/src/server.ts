import { serve } from "@hono/node-server";
import { app } from "./app";
import { startDeletionSchedule } from "./lib/account-deletion";
import { startBankSchedule } from "./lib/bank/refresh";
import { startCommitmentReminders } from "./lib/commitments/remind";
import { startGymSchedule } from "./lib/gym/schedule";

serve({ fetch: app.fetch, port: 3001 });
startBankSchedule();
startDeletionSchedule();
startGymSchedule();
startCommitmentReminders();
