/** Kekule registers its classes on the browser global. Never initialise a
 * second copy: objects from different class registries fail instanceof. */
export async function loadKekule() {
  const browser = window as Window & { Kekule?: any };
  if (!browser.Kekule?.ChemWidget?.Viewer) {
    await import("./runtime/kekule.min.cjs");
  }
  if (!browser.Kekule?.ChemWidget?.Viewer) {
    throw new Error("Unable to initialise Kekule.js");
  }
  return browser.Kekule;
}
