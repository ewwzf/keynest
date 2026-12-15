import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "@/db/schema";

// dev 下 Next 会热重载模块，没有这个单例会出现一堆连接池
const globalForDb = globalThis as unknown as { __keynestPool?: Pool };

// 非生产环境兜一个本机默认值：ESM 的 import 先于脚本里的 loadEnvFile 执行，
// 否则 seed 这类脚本会在模块初始化时就拿到 undefined 的连接串。
const connectionString =
  process.env.DATABASE_URL ??
  (process.env.NODE_ENV === "production" ? undefined : "postgres://postgres:postgres@127.0.0.1:5432/keynest");

export const pool =
  globalForDb.__keynestPool ??
  new Pool({
    connectionString,
    max: 10
  });

if (process.env.NODE_ENV !== "production") globalForDb.__keynestPool = pool;

export const db = drizzle(pool, { schema });
export { schema };