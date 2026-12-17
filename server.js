
import http from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import worker from "./src/index.js";

const {
  CLOUDFLARE_ACCOUNT_ID,
  CLOUDFLARE_API_TOKEN,
  CLEF_TOKEN,
  HOST = "0.0.0.0",
  PORT = "8080",
  UPSTREAM_TIMEOUT = "30000",
} = process.env;

for (const key of [
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLEF_TOKEN",
]) {
  if (!process.env[key]?.trim()) {
    console.error(`Missing environment variable: ${key}`);
    process.exit(1);
  }
}

const allowedModels = new Set([
  "@cf/cloudflare/clef",
  "@cf/cloudflare/clef-flash",
]);

const env = {
  CLEF_TOKEN,

  AI: {
    async run(model, input) {
      if (!allowedModels.has(model)) {
        throw new Error("Unsupported model");
      }

      const url =
        `https://api.cloudflare.com/client/v4/accounts/` +
        `${encodeURIComponent(CLOUDFLARE_ACCOUNT_ID)}/ai/run/${model}`;

      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(Number(UPSTREAM_TIMEOUT)),
        redirect: "error",
      });

      const body = await response.json();

      if (!response.ok || body.success !== true) {
        const error = new Error("Cloudflare API request failed");

        error.status = response.status;
        error.body = body;
        error.headers = response.headers;

        throw error;
      }

      if (!body.result || typeof body.result !== "object") {
        throw new Error("Invalid Cloudflare response");
      }

      return body.result;
    },
  },
};

const server = http.createServer(async (req, res) => {
  const started = Date.now();

  try {
    const url = new URL(req.url, "http://localhost");

    const options = {
      method: req.method,
      headers: req.headers,
    };

    if (!["GET", "HEAD"].includes(req.method)) {
      options.body = Readable.toWeb(req);
      options.duplex = "half";
    }

    const request = new Request(url, options);
    const response = await worker.fetch(request, env);

    res.writeHead(
      response.status,
      Object.fromEntries(response.headers)
    );

    if (response.body) {
      await pipeline(Readable.fromWeb(response.body), res);
    } else {
      res.end();
    }

    console.log(
      `${req.method} ${url.pathname} ` +
      `${response.status} ${Date.now() - started}ms`
    );
  } catch {
    console.error("Request processing failed");

    if (!res.headersSent) {
      res.writeHead(500, {
        "Content-Type": "application/json",
      });

      res.end(JSON.stringify({
        error: {
          type: "api_error",
          message: "Internal server error",
        },
      }));
    } else {
      res.destroy();
    }
  }
});

server.listen(Number(PORT), HOST, () => {
  console.log(`Clef Proxy listening on ${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
