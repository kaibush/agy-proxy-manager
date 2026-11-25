# Contributing

Use Go 1.25+ and Node.js 22.12+ (24 recommended). Build `web/dist` before building Go to embed the dashboard. Keep configuration, subscriptions and account data outside the repository.

```sh
cd web
npm ci
npm run format:check
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:ui
cd ..
go test ./...
go test -race ./common ./model ./service ./router
go vet ./...
```

For frontend development, run `npm run dev` in `web` and the Go Web service on port 7910. The Vite API proxy connects to that service. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` may select a locally installed Chrome for browser tests.

Keep HTTP handlers thin and business behavior in services. Persist state in model/store, preserve credential redaction, and test rollback/cancellation/process behavior when changing orchestration. Tests use subprocess fixtures and do not require personal subscriptions or a live AGY account.

Document user-visible behavior and platform limits. Never submit subscription tokens, raw credentials, admin tokens, private SQLite databases or account directories. Do not add global proxy, TUN or routing mutations.

Pull requests should explain the problem, resulting behavior and relevant validation. Runtime smoke tests must use isolated data/ports, preserving existing selected nodes and services.
