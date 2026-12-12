import { writeFile } from "atomically";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/payload/sqlite";

import * as schema from "../src/infrastructure/database/schema";

const empty = await generateDrizzleJson({}),
  tables = await generateDrizzleJson(schema),
  statements = await generateMigration(empty, tables),
  sql = statements
    .map((statement) =>
      statement.replace(
        /^CREATE (?<kind>TABLE|(?:UNIQUE )?INDEX) /u,
        "CREATE $<kind> IF NOT EXISTS ",
      ),
    )
    .join("\n");
await writeFile("dist/database/schema.sql", sql);
