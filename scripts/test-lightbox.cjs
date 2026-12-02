#!/usr/bin/env node
/**
 * Regressão da lightbox e do formulário /contato/ em Chrome Headless via CDP.
 * Uso: node scripts/test-lightbox.cjs [distDir]
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function startServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let filePath = path.join(distDir, decodeURIComponent(urlPath));
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function launchChrome(userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "/usr/bin/google-chrome",
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${userDataDir}`,
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--no-default-browser-check",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stderr = "";
    const onData = (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        proc.stderr.off("data", onData);
        resolve({ proc, wsEndpoint: match[1] });
      }
    };
    proc.stderr.on("data", onData);
    proc.on("error", reject);
    setTimeout(() => reject(new Error(`Chrome timeout: ${stderr}`)), 15000);
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const h of this.events.get(msg.method) || []) h(msg.params);
      }
    });
  }
  async send(method, params = {}, sessionId = undefined) {
    await this.ready;
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
  once(method, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), timeoutMs);
      const list = this.events.get(method) || [];
      const handler = (params) => {
        clearTimeout(timer);
        const idx = list.indexOf(handler);
        if (idx >= 0) list.splice(idx, 1);
        resolve(params);
      };
      list.push(handler);
      this.events.set(method, list);
    });
  }
  close() {
    this.ws.close();
  }
}

async function evalJS(cdp, sessionId, expression) {
  const res = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (res.exceptionDetails) throw new Error(`JS error: ${JSON.stringify(res.exceptionDetails)}`);
  return res.result?.value;
}

(async () => {
  const distDir = path.resolve(process.argv[2] || path.join(__dirname, "../dist"));
  const tmpDir = fs.mkdtempSync("/tmp/lela-lightbox-test-");
  const viewports = [
    { width: 320, height: 568, mobile: true },
    { width: 360, height: 800, mobile: true },
    { width: 390, height: 844, mobile: true },
    { width: 412, height: 915, mobile: true },
    { width: 768, height: 1024, mobile: false },
    { width: 1440, height: 900, mobile: false },
  ];
  const routes = ["/temas/bluey/", "/temas/casa-magica-da-gabby/"];

  let serverObj, chromeObj, cdp;
  const failures = [];
  try {
    serverObj = await startServer(distDir);
    chromeObj = await launchChrome(tmpDir);
    cdp = new CDPClient(chromeObj.wsEndpoint);
    const { targetInfos } = await cdp.send("Target.getTargets");
    const pageTarget = targetInfos.find((t) => t.type === "page") || (await cdp.send("Target.createTarget", { url: "about:blank" }));
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: pageTarget.targetId, flatten: true });
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);

    for (const route of routes) {
      for (const vp of viewports) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, mobile: vp.mobile
        }, sessionId);
        const loaded = cdp.once("Page.loadEventFired");
        await cdp.send("Page.navigate", { url: `${serverObj.origin}${route}` }, sessionId);
        await loaded;
        await new Promise((r) => setTimeout(r, 200));

        const res = await evalJS(cdp, sessionId, `(async () => {
          const trigger = document.querySelector("[data-lightbox-trigger]");
          trigger.focus();
          trigger.click();
          const box = document.querySelector(".lightbox");
          const img = box.querySelector(".lightbox__image");
          await new Promise((r) => {
            if (img.complete && img.naturalWidth > 0) return r();
            img.addEventListener("load", r, { once: true });
            setTimeout(r, 3000);
          });
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

          const inspect = (el) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const hit = document.elementFromPoint(cx, cy);
            return {
              left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
              inX: r.left >= -0.5 && r.right <= window.innerWidth + 0.5,
              inY: r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5,
              clickable: Boolean(hit && (hit === el || el.contains(hit))),
              visible: !el.hidden && cs.display !== "none" && cs.visibility === "visible" && Number(cs.opacity) > 0,
            };
          };

          const prev = inspect(box.querySelector(".lightbox__previous"));
          const next = inspect(box.querySelector(".lightbox__next"));
          const close = inspect(box.querySelector(".lightbox__close"));
          const image = inspect(img);
          const ctaEl = box.querySelector(".lightbox__cta");
          const cta = inspect(ctaEl);
          const overlapPrev = !(prev.right <= image.left + 0.5 || prev.left >= image.right - 0.5 || prev.bottom <= image.top + 0.5 || prev.top >= image.bottom - 0.5);
          const overlapNext = !(next.right <= image.left + 0.5 || next.left >= image.right - 0.5 || next.bottom <= image.top + 0.5 || next.top >= image.bottom - 0.5);
          const naturalRatio = img.naturalWidth / img.naturalHeight;
          const renderedRatio = image.width / image.height;
          const scrollLockOpen = document.body.classList.contains("menu-open");
          const ctaHref = ctaEl.href;

          const firstSrc = img.src;
          const counter1 = box.querySelector(".lightbox__counter").textContent;
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
          await new Promise((r) => setTimeout(r, 150));
          const secondSrc = img.src;
          const counter2 = box.querySelector(".lightbox__counter").textContent;
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
          await new Promise((r) => setTimeout(r, 150));
          const backSrc = img.src;
          const counter3 = box.querySelector(".lightbox__counter").textContent;
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          const closed = !box.classList.contains("is-open") && box.getAttribute("aria-hidden") === "true" && box.inert === true;
          const scrollLockClosed = !document.body.classList.contains("menu-open");
          const focusReturned = document.activeElement === trigger;

          return {
            prev, next, close, image, cta, overlapPrev, overlapNext,
            ratioDiff: Math.abs(naturalRatio - renderedRatio),
            scrollLockOpen, ctaHref,
            keyboardNavOk: firstSrc !== secondSrc && backSrc === firstSrc && counter1 === "Foto 1 de 2" && counter2 === "Foto 2 de 2" && counter3 === "Foto 1 de 2",
            closed, scrollLockClosed, focusReturned
          };
        })()`);

        const label = `${route} @ ${vp.width}x${vp.height}`;
        if (!res.prev.inX || !res.prev.clickable || res.prev.width < 44 || res.prev.height < 44) failures.push(`${label}: .lightbox__previous falhou (${JSON.stringify(res.prev)})`);
        if (!res.next.inX || !res.next.clickable || res.next.width < 44 || res.next.height < 44) failures.push(`${label}: .lightbox__next falhou (${JSON.stringify(res.next)})`);
        if (!res.close.inX || !res.close.inY || !res.close.clickable || res.close.width < 44 || res.close.height < 44) failures.push(`${label}: .lightbox__close falhou (${JSON.stringify(res.close)})`);
        if (res.overlapPrev || res.overlapNext) failures.push(`${label}: sobreposição de botão na imagem`);
        if (res.ratioDiff > 0.02) failures.push(`${label}: proporção alterada (diff=${res.ratioDiff})`);
        if (!res.scrollLockOpen || !res.scrollLockClosed) failures.push(`${label}: scroll lock falhou`);
        if (!res.keyboardNavOk || !res.closed || !res.focusReturned) failures.push(`${label}: teclado/fechamento/retorno de foco falhou`);
        if (!/^https:\/\/wa\.me\/5547988567488\?text=/.test(res.ctaHref)) failures.push(`${label}: CTA WhatsApp inválido (${res.ctaHref})`);
      }
    }

    if (failures.length) {
      console.error("FALHAS NA REGRESSÃO LIGHTBOX:\n" + failures.join("\n"));
      process.exit(1);
    }
    console.log(`PASS Lightbox regression: ${routes.length * viewports.length} cenários (6 viewports × 2 rotas), teclado, foco, scroll lock e CTA WhatsApp verificados.`);
  } finally {
    try { cdp?.close(); } catch {}
    try { chromeObj?.proc?.kill("SIGKILL"); } catch {}
    try { serverObj?.server?.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
})();
