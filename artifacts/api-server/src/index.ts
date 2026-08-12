import app from "./app";
import { logger } from "./lib/logger";
import { statIngestionService } from "./lib/statIngestion";
import { dailyGameImportService } from "./lib/dailyGameImport";
import { runStartupMigrations } from "./lib/dbStartupMigrations";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Apply idempotent startup migrations before accepting traffic.
// This ensures the unique index on games.external_id (and any future
// data-first migrations) are in place regardless of deploy order.
runStartupMigrations()
  .then(() => {
    app.listen(port, (err) => {
      if (err) {
        logger.error({ err }, "Error listening on port");
        process.exit(1);
      }

      logger.info({ port }, "Server listening");

      dailyGameImportService.start();
      statIngestionService.start();
    });
  })
  .catch((err) => {
    logger.error({ err }, "Startup migrations failed — server will not start");
    process.exit(1);
  });
