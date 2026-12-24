import { createRoot } from "react-dom/client";
import { createRef, StrictMode, useState } from "react";
import {
  Composer,
  Viewer,
  RenderThemeProvider,
  type ComposerRef,
} from "../src/index";
import "../vendor/kekule.css";
import "../src/style.css";
import "../src/composer.css";

const editor = createRef<ComposerRef>();
function Demo() {
  const [value, setValue] = useState("");
  const preview = new URLSearchParams(location.search).has("preview");
  if (!preview) return <Composer ref={editor} />;
  return (
    <div
      style={{
        height: "100%",
        display: "grid",
        gridTemplateRows: "minmax(340px,1fr) clamp(190px,31vh,300px)",
        gap: 8,
      }}
    >
      <Composer ref={editor} value={value} onChange={setValue} />
      <Viewer lazy value={value} onChange={setValue} enableEdit />
    </div>
  );
}
createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <RenderThemeProvider storageKey="hcqr-example-theme">
      <Demo />
    </RenderThemeProvider>
  </StrictMode>,
);
// Only the standalone demo exposes its public instance in the console.
Object.assign(window, { editor });
