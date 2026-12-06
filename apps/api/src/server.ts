import { serve } from "@hono/node-server";
import { app } from "./app";
import { startDeletionSchedule } from "./lib/account-deletion";
import { startBankSchedule } from "./lib/bank/refresh";
import { startCommitmentReminders } from "./lib/commitments/remind";
import { startConversationSchedule } from "./lib/conversations/schedule";
import { startGymSchedule } from "./lib/gym/schedule";
import { startPatternSchedule } from "./lib/notify/pattern-schedule";
import { startLogoPrefetch } from "./lib/period/logos";

serve({ fetch: app.fetch, port: 3001 });
startBankSchedule();
startDeletionSchedule();
startConversationSchedule();
startGymSchedule();
startCommitmentReminders();
startPatternSchedule();
startLogoPrefetch();
