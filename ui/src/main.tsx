
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./styles/shell.css";

class Boundary extends (await import("react")).Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="boot" style={{ flexDirection: "column", gap: 12, padding: 32, textAlign: "center" }}>
        <h2>Something went wrong</h2>
        <pre className="selectable mono" style={{ maxWidth: 720, whiteSpace: "pre-wrap", color: "var(--err)" }}>{this.state.error.message}</pre>
        <button className="btn primary" onClick={() => location.reload()}>Reload Forgeline</button>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  
    <Boundary>
      <App />
    </Boundary>
  ,
);
