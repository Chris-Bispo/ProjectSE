import { openDb } from './db.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1'; // só este computador; use HOST=0.0.0.0 para jogar em rede local
createApp(openDb()).listen(port, host, () => console.log(`SE RPG em http://${host}:${port}`));
