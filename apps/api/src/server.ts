import { serve } from "@hono/node-server";
import { app } from "./app";
import { startBankSchedule } from "./lib/bank/refresh";
import { startGymSchedule } from "./lib/gym/schedule";

serve({ fetch: app.fetch, port: 3001 });
startBankSchedule();
startGymSchedule();
