# /api/hr 只刪不加紀律（第一性審查第 20 項）

`src/app/api/hr/route.js` 是上帝端點（約 1,960 行、35 種 body.type dispatch）。紀律：

- **新功能開獨立 route**（`src/app/api/hr/<功能>/route.js`），不准再往 route.js 加 body.type。
- 修 bug 可以改既有 handler；改的時候順手把能抽的邏輯抽到 `src/lib/`。
- 搬移優先序：先搬自成一體的 handler 群（job-order 系列、member 系列），一次一群，搬完刪原 dispatch，前端呼叫點同步改。
- 天花板由 `tests/hr-big-items-guard.test.mjs` 守衛：行數與 body.type 種類只准下降；調高天花板必須先刪等量舊碼並在 PR 說明。
