// Loads .env from the bot's folder, no matter which folder the bot was started from.
// bot.js imports this first, so every other file already sees the settings when it loads.
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });
