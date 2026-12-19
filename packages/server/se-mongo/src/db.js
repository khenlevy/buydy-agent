import { existsSync } from "node:fs";
import { MongoClient } from "mongodb";
import mongoose from "mongoose";
import logger from "@buydy/se-logger";

let clientPromise = null;
let globalDb = null;

function isDockerRuntime() {
  try {
    return existsSync("/.dockerenv");
  } catch {
    return false;
  }
}

/** Compose service name `mongo` only resolves inside the stack; on a laptop use the SSH tunnel. */
function resolveMongoHostForConnect(host) {
  if (isDockerRuntime()) return host;
  if (process.env.BU_DISABLE_MONGO_TUNNEL_REWRITE === "1") return host;
  if (host === "mongo") return process.env.MONGO_TUNNEL_HOST || "127.0.0.1";
  return host;
}

/**
 * Laptop dev: SSH tunnel forwards remote 27017 to localhost. A URL whose host is `mongo`
 * is rewritten to the tunnel endpoint. Any other host is left alone.
 */
function rewriteMongoHostForDevTunnel(url) {
  if (
    process.env.BU_DISABLE_MONGO_TUNNEL_REWRITE === "1" ||
    typeof url !== "string" ||
    !url.startsWith("mongodb://")
  ) {
    return url;
  }

  const tunnelHost = process.env.MONGO_TUNNEL_HOST || "127.0.0.1";
  const withoutScheme = url.slice("mongodb://".length);
  const at = withoutScheme.lastIndexOf("@");
  const hostAndRest = at >= 0 ? withoutScheme.slice(at + 1) : withoutScheme;

  const slash = hostAndRest.indexOf("/");
  const q = hostAndRest.indexOf("?");
  let delim = hostAndRest.length;
  if (slash >= 0) delim = Math.min(delim, slash);
  if (q >= 0) delim = Math.min(delim, q);

  const hostPort = hostAndRest.slice(0, delim);
  const rest = hostAndRest.slice(delim);

  let host;
  let portPart;
  if (hostPort.startsWith("[")) {
    const end = hostPort.indexOf("]");
    if (end < 0) return url;
    host = hostPort.slice(1, end);
    const after = hostPort.slice(end + 1);
    portPart = after.startsWith(":") ? after.slice(1) : null;
  } else {
    const colon = hostPort.indexOf(":");
    if (colon >= 0) {
      host = hostPort.slice(0, colon);
      portPart = hostPort.slice(colon + 1) || null;
    } else {
      host = hostPort;
      portPart = null;
    }
  }

  if (host !== "mongo") return url;

  const newHostPort = portPart ? `${tunnelHost}:${portPart}` : `${tunnelHost}:27017`;
  const prefix = at >= 0 ? withoutScheme.slice(0, at + 1) : "";
  return `mongodb://${prefix}${newHostPort}${rest}`;
}

function injectCredentialsIntoUrl(url, username, password) {
  let u = url;
  const hasAuth = u.includes("@") && (u.includes("mongodb://") || u.includes("mongodb+srv://"));

  if (!hasAuth && username && password) {
    if (u.includes("mongodb+srv://")) {
      u = u.replace("mongodb+srv://", `mongodb+srv://${username}:${password}@`);
    } else if (u.includes("mongodb://")) {
      const match = u.match(/^mongodb:\/\/([^/]+)/);
      if (match) {
        const restOfUrl = u.substring(match[0].length);
        u = `mongodb://${username}:${password}@${match[1]}${restOfUrl}`;
      }
    }
  }

  if (!u.includes("authSource=") && username && password) {
    u += (u.includes("?") ? "&" : "?") + "authSource=admin";
  }

  return u;
}

function buildMongoUrl() {
  const host = resolveMongoHostForConnect(process.env.MONGO_HOST || "localhost");
  const port = process.env.MONGO_PORT || 27017;
  const username = process.env.MONGO_USERNAME;
  const password = process.env.MONGO_PASSWORD;
  const database = process.env.MONGO_DATABASE || "markets_data";

  const preferHostPort =
    Object.hasOwn(process.env, "MONGO_HOST") || Object.hasOwn(process.env, "MONGO_PORT");

  if (isDockerRuntime() && process.env.MONGO_URL) {
    const url = injectCredentialsIntoUrl(process.env.MONGO_URL, username, password);
    return { url, dbName: database };
  }

  if (process.env.MONGO_URL && !preferHostPort) {
    const raw = rewriteMongoHostForDevTunnel(process.env.MONGO_URL);
    const url = injectCredentialsIntoUrl(raw, username, password);
    return { url, dbName: database };
  }

  if (host.includes(".mongodb.net")) {
    return {
      url: `mongodb+srv://${username}:${password}@${host}/?retryWrites=true&w=majority`,
      dbName: database,
    };
  }

  let url = `mongodb://`;
  if (username && password) {
    url += `${username}:${password}@`;
    url += `${host}:${port}/${database}?authSource=admin`;
  } else {
    url += `${host}:${port}`;
  }

  return {
    url,
    dbName: database,
  };
}

export async function getDatabase() {
  if (globalDb && mongoose.connection.readyState === 1) {
    return globalDb;
  }

  if (!clientPromise) {
    const { url, dbName } = buildMongoUrl();

    logger.business("🔗 Connecting to MongoDB...");

    clientPromise = Promise.all([
      new MongoClient(url, {
        serverSelectionTimeoutMS: 30000,
        connectTimeoutMS: 30000,
        retryWrites: true,
        retryReads: true,
        maxPoolSize: 20,
      }).connect(),
      (() => {
        mongoose.set("strictQuery", true);
        return mongoose.connect(url, {
          dbName,
          serverSelectionTimeoutMS: 30000,
          connectTimeoutMS: 30000,
          maxPoolSize: 20,
        });
      })(),
    ])
      .then(async ([client]) => {
        logger.business("✅ MongoClient connected");
        logger.business("✅ Mongoose connected");
        globalDb = client.db(dbName);
        return globalDb;
      })
      .catch((err) => {
        logger.business("MongoDB connection error", {
          action: "mongoConnectFailed",
          reason: "mongo_connect_failed",
          error: err.message,
        });
        clientPromise = null;
        throw err;
      });
  }

  return clientPromise;
}

/** The database when this process is already connected; null otherwise. */
export function getDatabaseIfConnected() {
  if (!globalDb || mongoose.connection.readyState !== 1) return null;
  return globalDb;
}

export async function ensureConnected() {
  if (mongoose.connection.readyState !== 1 || !globalDb) {
    await getDatabase();
  }
  if (mongoose.connection.readyState !== 1) {
    throw new Error("Mongoose connection is not in connected state");
  }
  return true;
}

export async function closeDatabase() {
  if (clientPromise) {
    const db = await clientPromise;
    await db.client?.close?.();
    await mongoose.disconnect();
    clientPromise = null;
    globalDb = null;
    logger.business("✅ Closed MongoDB and Mongoose");
  }
}

/**
 * True when `url` answers a ping within timeoutMs. A failure is false, not a throw.
 * The URL is never logged.
 * @param {string} url
 * @param {number} [timeoutMs]
 */
export async function pingMongo(url, timeoutMs = 2000) {
  const client = new MongoClient(url, {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
  });
  try {
    await client.connect();
    await client.db().command({ ping: 1 });
    return true;
  } catch {
    return false;
  } finally {
    await client.close().catch(() => {
      // A refused ping already returned false. Closing that socket can throw, and the close is not a second failure.
    });
  }
}
