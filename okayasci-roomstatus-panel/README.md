# Room Status (Grafana panel plugin)

One status card per series; clicking a card sets a dashboard variable. The second panel of my SEN0415 final project,
see the [main README](../README.md) and [src/README.md](src/README.md).

```bash
npm install
npm run dev          # watch build into dist/
npm run build
npm run test:ci
npm run typecheck
npm run lint
```

`src/rooms.ts` holds the logic (cards, trend, sparkline, grid), `src/components/RoomStatusPanel.tsx` the rendering.

Developed by Okay Aşcı (1900004115).
