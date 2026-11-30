import { spawn } from "node:child_process";

const webPort = process.env.PORT || "8080";
const serverPort = process.env.GAME_SERVER_PORT || "3001";

const web = spawn("npx", ["next", "start", "-p", webPort], {
  stdio: "inherit",
  env: { ...process.env, PORT: webPort },
});

const server = spawn("npx", ["tsx", "server/index.ts"], {
  stdio: "inherit",
  env: { ...process.env, PORT: serverPort },
});

let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  web.kill("SIGTERM");
  server.kill("SIGTERM");
  setTimeout(() => process.exit(code), 1500);
}

web.on("exit", (code) => {
  if (!shuttingDown) shutdown(code ?? 1);
});

server.on("exit", (code) => {
  if (!shuttingDown) shutdown(code ?? 1);
});

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
