# Twiggy Genie
Run the backend first. Then:

    cp .env.example .env
    npm install
    npm run build
    node --env-file=.env server.js

Open http://localhost:3000. Render: build `npm install && npm run build`, start `npm start`. One instance only (sessions are in memory).
