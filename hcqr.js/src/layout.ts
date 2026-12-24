// One request at a time. The standalone Indigo worker uses command numbers,
// not request identifiers, and is loaded only for SMILES conversion or layout.
let worker: Worker | undefined;
let queue: Promise<unknown> = Promise.resolve();

function request(target: Worker, type: number, data?: unknown) {
  return new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => fail("结构排版超时"), 30000);
    const fail = (message: string) => {
      clearTimeout(timer);
      target.terminate();
      worker = undefined;
      reject(new Error(message));
    };
    target.onerror = (event) => fail(event.message || "无法启动 Indigo");
    target.onmessage = ({ data: result }) => {
      if (result.type !== type) return;
      clearTimeout(timer);
      target.onmessage = null;
      target.onerror = null;
      if (result.hasError) reject(new Error(result.error));
      else resolve(result.payload);
    };
    target.postMessage({ type, data });
  });
}

function run(struct: string, type: 1 | 2, format: string): Promise<string> {
  const job = queue.then(async () => {
    if (!worker) {
      const { default: code } = await import("./runtime/indigo.js");
      const url = URL.createObjectURL(
        new Blob([code], { type: "text/javascript" }),
      );
      try {
        worker = new Worker(url, { type: "module", name: "hcqr-layout" });
        await request(worker, 0);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const data = await request(worker, type, {
      struct,
      format,
      options:
        type === 1
          ? { "smiles-saving-format": "daylight" }
          : {
              "dearomatize-on-load": true,
              "output-content-type": "application/json",
            },
    });
    if (type === 1 && typeof data === "string" && data) return data;
    if (!data?.struct) throw new Error("无法解析 SMILES");
    return data.struct as string;
  });
  queue = job.catch(() => undefined);
  return job;
}

export const layoutSmiles = (smiles: string) => run(smiles, 2, "molfile");
// Bracketed ions and isotopes need explicit H counts in SMILES. The
// native KCJ and MOL retain them but the HC native SMILES writer can
// omit them (e.g. [NH4+] becomes [N+]). Use the local worker for SMILES.
export const toSmiles = (molfile: string) => run(molfile, 1, "smiles");
