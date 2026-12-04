require("dotenv/config");

const FORBIDDEN_ENVIRONMENT_LABEL = /(^|[._-])(prod(?:uction)?|stage|staging)(?=$|[._-])/i;
const PROTECTED_TARGETS = new Set([
  "psychedecode-o75kex/psychedecode",
]);

function parseTarget(value, allowCredentials) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Migration target configuration is invalid.");
  }

  if (
    url.protocol !== "mysql:"
    || !url.hostname
    || url.pathname.length < 2
    || url.hash
    || (!allowCredentials && (url.username || url.password || url.search))
  ) {
    throw new Error("Migration target configuration is invalid.");
  }

  let database;
  try {
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error("Migration target configuration is invalid.");
  }

  if (!database || database.includes("/")) {
    throw new Error("Migration target configuration is invalid.");
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (FORBIDDEN_ENVIRONMENT_LABEL.test(host) || FORBIDDEN_ENVIRONMENT_LABEL.test(database)) {
    throw new Error("Only an explicitly allowlisted development database target is permitted.");
  }

  const port = url.port ? String(Number(url.port)) : "3306";
  return {
    host,
    port,
    database: database.toLowerCase(),
  };
}

function formatTarget(target) {
  return `${target.host}:${target.port}/${target.database}`;
}

function validateMigrationTarget(env) {
  if (env.NODE_ENV !== "development") {
    throw new Error("Prisma migrations are permitted only for an explicitly allowlisted development target.");
  }

  if (!env.DATABASE_URL) {
    throw new Error("Migration target configuration is required.");
  }

  const currentTarget = parseTarget(env.DATABASE_URL, true);
  if (PROTECTED_TARGETS.has(`${currentTarget.host}/${currentTarget.database}`)) {
    throw new Error("Protected database migration target is not permitted.");
  }

  if (!env.PRISMA_MIGRATION_ALLOWED_TARGETS) {
    throw new Error("No approved development migration targets are configured.");
  }

  const approvedTargets = env.PRISMA_MIGRATION_ALLOWED_TARGETS
    .split(",")
    .map((target) => target.trim())
    .filter(Boolean)
    .map((target) => formatTarget(parseTarget(target, false)));

  const formattedCurrentTarget = formatTarget(currentTarget);
  if (!approvedTargets.includes(formattedCurrentTarget)) {
    throw new Error("The configured database is not an approved development migration target.");
  }

  return formattedCurrentTarget;
}

if (require.main === module) {
  try {
    validateMigrationTarget(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateMigrationTarget };
