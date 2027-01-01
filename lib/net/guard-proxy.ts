import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { publicAddress } from "./safe-fetch";

// The only way out for the agent's browser.
//
// The browser opens an address somebody typed in, and then runs whatever that page asks for. A
// page can ask for http://localhost:5432 as easily as for a picture. Checking the first address
// isn't enough, and checking each one inside the browser leaves a gap between the check and the
// connection. So the browser is given no network of its own: everything goes through here, the
// name is looked up once, and the connection is made to that same address.

const PORTS = new Set([80, 443, 8080, 8443]);

export type GuardProxy = { url: string; close: () => void };

export async function startGuardProxy(address: (host: string) => Promise<string> = publicAddress): Promise<GuardProxy> {
  const open = new Set<net.Socket>();
  const keep = (s: net.Socket) => { open.add(s); s.on("close", () => open.delete(s)); s.on("error", () => s.destroy()); };

  const server = http.createServer(async (req, res) => {
    const refuse = (status: number) => { if (!res.headersSent) res.writeHead(status); res.end(); };
    try {
      const u = new URL(req.url ?? ""), port = Number(u.port || 80);
      // Reading only. Nothing the agent looks at should be sent a form.
      if (u.protocol !== "http:" || !PORTS.has(port) || !["GET", "HEAD"].includes(req.method ?? "")) return refuse(403);
      const host = await address(u.hostname);
      const up = http.request({ host, port, method: req.method, path: u.pathname + u.search, headers: { ...req.headers, host: u.host }, timeout: 15_000 }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
      up.on("timeout", () => up.destroy());
      up.on("error", () => refuse(502));
      up.end();
    } catch { refuse(403); }
  });
  server.on("connection", keep);
  // https, and web sockets: the browser asks for a tunnel to a host and port.
  server.on("connect", async (req, client: net.Socket, head) => {
    const m = (req.url ?? "").match(/^\[?([^\]]+)\]?:(\d+)$/), port = Number(m?.[2]);
    try {
      if (!m || !PORTS.has(port)) throw new Error("refused");
      const up = net.connect(port, await address(m[1]), () => { client.write("HTTP/1.1 200 OK\r\n\r\n"); up.write(head); up.pipe(client); client.pipe(up); });
      keep(up);
      up.setTimeout(20_000, () => up.destroy());
      client.on("close", () => up.destroy());
      up.on("close", () => client.destroy());
    } catch { client.end("HTTP/1.1 403 Forbidden\r\n\r\n"); }
  });

  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(0, "127.0.0.1", ok); });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => { for (const s of open) s.destroy(); server.close(); },
  };
}
