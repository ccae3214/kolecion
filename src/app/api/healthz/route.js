// /api/health 的別名（監控工具常用 healthz）；實作只有一份，見 ../health/route.js。
export { GET, runtime, dynamic } from '../health/route';
