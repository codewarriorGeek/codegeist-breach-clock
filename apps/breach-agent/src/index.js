/** Entry point: one JSON log line per event, on stdout (journald on the server). */
import { createServer } from "./server.js";

const log = (record) => console.log(JSON.stringify({ at: new Date().toISOString(), ...record }));
const port = Number(process.env.PORT || 3932);
const { app } = createServer({ log });
app.listen(port, "127.0.0.1", () => log({ event: "listening", port }));
